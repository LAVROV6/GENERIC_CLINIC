import { Router } from 'express';
import { passportSchema, type PassportInput } from '@ivf/shared';
import { ah, badRequest, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { decryptText, encryptText } from '../common/crypto';
import { prisma, type Tx } from '../db';
import { requirePermission } from '../auth/middleware';

/** Passport details (one current passport per client). The number is stored encrypted. */
export const clientPassportRouter = Router({ mergeParams: true });

const day = (v: string | null | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : v === null ? null : undefined);
const countrySel = { select: { id: true, iso2: true, nameFr: true, nameEn: true, nameAr: true } } as const;

type PassportRow = NonNullable<Awaited<ReturnType<typeof loadPassport>>>;
const loadPassport = (clientId: string, db: Tx | typeof prisma = prisma) =>
  db.clientPassport.findUnique({
    where: { clientId },
    include: { issuingCountry: countrySel, nationality: countrySel, updatedBy: { select: { id: true, name: true } } },
  });

/** API shape: decrypted number, no ciphertext. */
export function passportView(p: PassportRow) {
  const { passportNumberEncrypted, ...rest } = p;
  let passportNumber = '';
  try { passportNumber = decryptText(passportNumberEncrypted); } catch { /* key rotated: shown empty */ }
  return { ...rest, passportNumber };
}

export async function savePassport(db: Tx, clientId: string, input: PassportInput, userId: string) {
  const data = {
    documentType: input.documentType ?? null,
    passportNumberEncrypted: encryptText(input.passportNumber),
    issuingCountryId: input.issuingCountryId ?? null,
    nationalityId: input.nationalityId ?? null,
    surname: input.surname ?? null,
    givenNames: input.givenNames ?? null,
    sex: input.sex ?? null,
    dateOfBirth: day(input.dateOfBirth) ?? null,
    placeOfBirth: input.placeOfBirth ?? null,
    issueDate: day(input.issueDate) ?? null,
    expiryDate: day(input.expiryDate) ?? null,
    issuingAuthority: input.issuingAuthority ?? null,
    mrzVerified: input.mrzVerified,
    notes: input.notes ?? null,
    sourceDocumentId: input.sourceDocumentId ?? null,
    updatedById: userId,
  };
  if (data.issueDate && data.expiryDate && data.issueDate > data.expiryDate) throw badRequest('passport_dates_invalid');
  await db.clientPassport.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
}

clientPassportRouter.get('/:clientId/passport', requirePermission('clients:read'), ah(async (req, res) => {
  const p = await loadPassport(req.params.clientId);
  res.json(p ? passportView(p) : null);
}));

clientPassportRouter.put('/:clientId/passport', requirePermission('clients:write'), ah(async (req, res) => {
  const clientId = req.params.clientId;
  const input = passportSchema.parse(req.body);
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, anonymisedAt: true } });
  if (!client) throw notFound('client');
  if (client.anonymisedAt) throw badRequest('client_anonymised');
  if (input.sourceDocumentId) {
    const doc = await prisma.document.findFirst({ where: { id: input.sourceDocumentId, clientId }, select: { id: true } });
    if (!doc) throw badRequest('invalid_source_document');
  }
  const existed = await prisma.clientPassport.findUnique({ where: { clientId }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    await savePassport(tx, clientId, input, req.user!.id);
    // The number itself is never written to the audit log.
    await audit(req, { action: existed ? 'update' : 'create', entity: 'passport', entityId: clientId, clientId }, tx);
  });
  res.json(passportView((await loadPassport(clientId))!));
}));

clientPassportRouter.delete('/:clientId/passport', requirePermission('clients:write'), ah(async (req, res) => {
  const clientId = req.params.clientId;
  const r = await prisma.clientPassport.deleteMany({ where: { clientId } });
  if (!r.count) throw notFound('passport');
  await audit(req, { action: 'delete', entity: 'passport', entityId: clientId, clientId });
  res.status(204).end();
}));
