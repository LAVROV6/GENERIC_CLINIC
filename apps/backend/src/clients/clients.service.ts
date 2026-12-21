import {
  normalizeEmail, normalizeName, normalizePhoneDigits, toE164, computeReadiness,
  type ClientListQuery,
} from '@ivf/shared';
import { prisma, type Prisma, type Tx } from '../db';
import { notFound } from '../common/errors';
import { getReadinessConfig } from '../settings/settings.service';

export interface DuplicateCandidate {
  id: string;
  reference: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
  email: string | null;
  phone: string | null;
  archivedAt: Date | null;
  reasons: string[];
}

interface DupInput {
  firstName?: string | null;
  lastName?: string | null;
  dateOfBirth?: Date | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
}

/** Normalised columns stored alongside the client for indexed duplicate detection. */
export function normalizedColumns(c: DupInput) {
  return {
    firstNameNorm: normalizeName(c.firstName ?? ''),
    lastNameNorm: normalizeName(c.lastName ?? ''),
    emailNorm: normalizeEmail(c.email),
    phoneNorm: normalizePhoneDigits(c.phone ?? c.whatsapp),
  };
}

/**
 * Duplicate rules (any one is enough to warn):
 *  - same e-mail
 *  - same phone/WhatsApp digits
 *  - same first + last name AND same date of birth
 *  - same first + last name with no date of birth on either side
 */
export async function findDuplicates(c: DupInput, excludeId?: string, db: Tx | typeof prisma = prisma): Promise<DuplicateCandidate[]> {
  const n = normalizedColumns(c);
  const phones = [normalizePhoneDigits(c.phone), normalizePhoneDigits(c.whatsapp)].filter(Boolean) as string[];
  const or: Prisma.ClientWhereInput[] = [{ firstNameNorm: n.firstNameNorm, lastNameNorm: n.lastNameNorm }];
  if (n.emailNorm) or.push({ emailNorm: n.emailNorm });
  if (phones.length) or.push({ phoneNorm: { in: phones } });
  const rows = await db.client.findMany({
    where: { OR: or, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    select: { id: true, reference: true, firstName: true, lastName: true, dateOfBirth: true, email: true, phone: true, whatsapp: true, archivedAt: true, firstNameNorm: true, lastNameNorm: true, emailNorm: true, phoneNorm: true },
    take: 20,
  });
  const dob = c.dateOfBirth ? new Date(c.dateOfBirth).toISOString().slice(0, 10) : null;
  const out: DuplicateCandidate[] = [];
  for (const r of rows) {
    const reasons: string[] = [];
    if (n.emailNorm && r.emailNorm === n.emailNorm) reasons.push('email');
    if (r.phoneNorm && phones.includes(r.phoneNorm)) reasons.push('phone');
    if (r.firstNameNorm === n.firstNameNorm && r.lastNameNorm === n.lastNameNorm) {
      const rdob = r.dateOfBirth ? r.dateOfBirth.toISOString().slice(0, 10) : null;
      if (dob && rdob && dob === rdob) reasons.push('name_and_dob');
      else if (!dob || !rdob) reasons.push('name');
    }
    if (reasons.length) {
      out.push({ id: r.id, reference: r.reference, firstName: r.firstName, lastName: r.lastName, dateOfBirth: r.dateOfBirth, email: r.email, phone: r.phone, archivedAt: r.archivedAt, reasons });
    }
  }
  return out;
}

/** IVF-2026-0001 style reference, serialised with an advisory lock to avoid races. */
export async function nextReference(tx: Tx, date = new Date()): Promise<string> {
  const year = date.getUTCFullYear();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('client_reference'))`;
  const last = await tx.client.findFirst({
    where: { reference: { startsWith: `IVF-${year}-` } },
    orderBy: { reference: 'desc' },
    select: { reference: true },
  });
  const n = last ? parseInt(last.reference.split('-')[2], 10) + 1 : 1;
  return `IVF-${year}-${String(n).padStart(4, '0')}`;
}

export function phoneFields<T extends { phone?: string | null; whatsapp?: string | null; emergencyContactPhone?: string | null }>(d: T): T {
  const out = { ...d };
  if (d.phone !== undefined) out.phone = toE164(d.phone) ?? d.phone;
  if (d.whatsapp !== undefined) out.whatsapp = toE164(d.whatsapp) ?? d.whatsapp;
  if (d.emergencyContactPhone !== undefined) out.emergencyContactPhone = toE164(d.emergencyContactPhone) ?? d.emergencyContactPhone;
  return out;
}

export function buildClientWhere(q: Partial<ClientListQuery>): Prisma.ClientWhereInput {
  const where: Prisma.ClientWhereInput = {};
  const and: Prisma.ClientWhereInput[] = [];
  if (q.archived === 'true') where.archivedAt = { not: null };
  else if (q.archived !== 'all') where.archivedAt = null;
  if (q.status) where.status = q.status;
  if (q.stage) where.journeyStage = q.stage;
  if (q.language) where.preferredLanguage = q.language;
  if (q.coordinatorId) where.assignedCoordinatorId = q.coordinatorId;
  if (q.countryId) and.push({ OR: [{ residenceCountryId: q.countryId }, { nationalityId: q.countryId }] });
  if (q.treatmentTypeId) where.treatments = { some: { treatmentTypeId: q.treatmentTypeId } };
  if (q.from || q.to) where.registeredAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) };
  if (q.q) {
    const term = q.q.trim();
    const norm = normalizeName(term);
    const digits = term.replace(/\D/g, '');
    const or: Prisma.ClientWhereInput[] = [
      { reference: { contains: term, mode: 'insensitive' } },
      { firstNameNorm: { contains: norm } },
      { lastNameNorm: { contains: norm } },
      { email: { contains: term, mode: 'insensitive' } },
    ];
    if (digits.length >= 4) or.push({ phoneNorm: { contains: digits } });
    // "Jane Doe" → both parts
    const parts = norm.split(' ');
    if (parts.length > 1) or.push({ AND: parts.map((p) => ({ OR: [{ firstNameNorm: { contains: p } }, { lastNameNorm: { contains: p } }] })) });
    and.push({ OR: or });
  }
  if (and.length) where.AND = and;
  return where;
}

export const clientListInclude = {
  nationality: true,
  residenceCountry: true,
  assignedCoordinator: { select: { id: true, name: true } },
  treatments: { include: { treatmentType: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.ClientInclude;

export async function loadReadinessInput(clientId: string, db: Tx | typeof prisma = prisma) {
  const c = await db.client.findUnique({
    where: { id: clientId },
    select: {
      accommodationRequired: true, transferRequired: true,
      appointments: { select: { status: true } },
      flights: { select: { status: true, direction: true } },
      accommodations: { select: { status: true } },
      transfers: { select: { status: true, type: true } },
      documents: { select: { category: true, status: true, archivedAt: true } },
    },
  });
  if (!c) throw notFound('client');
  return c;
}

export async function clientReadiness(clientId: string) {
  return computeReadiness(await loadReadinessInput(clientId), await getReadinessConfig());
}
