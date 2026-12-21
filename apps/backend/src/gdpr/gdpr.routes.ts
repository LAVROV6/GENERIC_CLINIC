import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import archiver from 'archiver';
import { anonymiseSchema, retentionSettingsSchema } from '@ivf/shared';
import { passportView } from '../clients/passport';
import { ah, badRequest, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { decryptText } from '../common/crypto';
import { config } from '../config';
import { prisma } from '../db';
import { can, requirePermission } from '../auth/middleware';
import { readDecrypted } from '../documents/storage';
import { getSetting, setSetting } from '../settings/settings.service';

export const gdprRouter = Router();
gdprRouter.use(requirePermission('gdpr:manage'));

export const getRetention = () => getSetting('retention', { retentionYears: 10 });

/** Right of access / portability: everything held about one client, as JSON + original documents, in a ZIP. */
gdprRouter.get('/clients/:id/export', ah(async (req, res) => {
  const c = await prisma.client.findUnique({
    where: { id: req.params.id },
    include: {
      nationality: true, residenceCountry: true, treatments: { include: { treatmentType: true } },
      appointments: { include: { history: true, doctor: true, location: true } }, flights: true, accommodations: true, transfers: true,
      documents: true, tasks: true, communications: true, payments: true, quotes: true, journeyEvents: true, clinicalNotes: true,
      partner: { select: { reference: true, firstName: true, lastName: true } },
      passport: { include: { issuingCountry: true, nationality: true } },
    },
  });
  if (!c) throw notFound('client');
  const { clinicalNotes, firstNameNorm: _a, lastNameNorm: _b, emailNorm: _c, phoneNorm: _d, documents, passport, ...data } = c;
  const exportData = {
    exportedAt: new Date().toISOString(),
    client: data,
    passport: passport ? passportView(passport as never) : null,
    documents: documents.map(({ storageKey: _s, ...d }) => d),
    clinicalNotes: can(req, 'clinical:read') ? clinicalNotes.map(({ bodyEncrypted, ...n }) => ({ ...n, body: decryptText(bodyEncrypted) })) : 'not included (no clinical access)',
  };
  await audit(req, { action: 'gdpr_export', entity: 'client', entityId: c.id, clientId: c.id });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${c.reference}_data-export.zip"`);
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (e) => res.destroy(e));
  zip.pipe(res);
  zip.append(JSON.stringify(exportData, null, 2), { name: `${c.reference}/client-data.json` });
  for (const d of documents) {
    if (d.isConfidential && !can(req, 'documents:confidential')) continue;
    try {
      zip.append(await readDecrypted(d.storageKey), { name: `${c.reference}/documents/${d.category}_${d.id.slice(0, 8)}_${d.originalName}` });
    } catch { /* missing file: listed in JSON only */ }
  }
  await zip.finalize();
}));

/**
 * Right to erasure / end of retention: removes personal data but keeps anonymous statistics
 * (dates, statuses, treatment categories, country). Irreversible. Documents are deleted from disk.
 * Note: invoices may have to be kept for accounting — check the legal retention period first.
 */
gdprRouter.post('/clients/:id/anonymise', ah(async (req, res) => {
  const { confirmReference } = anonymiseSchema.parse(req.body);
  const c = await prisma.client.findUnique({
    where: { id: req.params.id },
    include: { documents: { select: { storageKey: true } }, scans: { where: { documentId: null }, select: { storageKey: true } } },
  });
  if (!c) throw notFound('client');
  if (c.anonymisedAt) throw badRequest('already_anonymised');
  if (confirmReference !== c.reference) throw badRequest('reference_mismatch');
  await prisma.$transaction(async (tx) => {
    await tx.client.updateMany({ where: { partnerId: c.id }, data: { partnerId: null } });
    await tx.client.update({
      where: { id: c.id },
      data: {
        firstName: 'Anonymised', lastName: c.reference, firstNameNorm: 'anonymised', lastNameNorm: c.reference.toLowerCase(),
        dateOfBirth: null, gender: null, city: null, email: null, emailNorm: null, phone: null, whatsapp: null, phoneNorm: null,
        emergencyContactName: null, emergencyContactPhone: null, adminNotes: null, partnerId: null, consentAutoMessages: false,
        needsFollowUp: false, anonymisedAt: new Date(), archivedAt: c.archivedAt ?? new Date(),
      },
    });
    await tx.documentScan.deleteMany({ where: { clientId: c.id } });
    await tx.clientPassport.deleteMany({ where: { clientId: c.id } });
    await tx.document.deleteMany({ where: { clientId: c.id } });
    await tx.clinicalNote.deleteMany({ where: { clientId: c.id } });
    await tx.communicationLog.deleteMany({ where: { clientId: c.id } });
    await tx.task.deleteMany({ where: { clientId: c.id } });
    await tx.appointment.updateMany({ where: { clientId: c.id }, data: { notes: null, cancellationReason: null } });
    await tx.appointmentHistory.updateMany({ where: { appointment: { clientId: c.id } }, data: { note: null } });
    await tx.flightBooking.updateMany({ where: { clientId: c.id }, data: { bookingReference: null, notes: null, ticketDocumentId: null } });
    await tx.accommodation.updateMany({ where: { clientId: c.id }, data: { bookingReference: null, notes: null, address: null, documentId: null } });
    await tx.airportTransfer.updateMany({ where: { clientId: c.id }, data: { notes: null, dropOffArrangement: null } });
    await tx.clientTreatment.updateMany({ where: { clientId: c.id }, data: { notes: null } });
    await tx.paymentRecord.updateMany({ where: { clientId: c.id }, data: { notes: null, paymentReference: null } });
    await tx.clientJourneyEvent.updateMany({ where: { clientId: c.id }, data: { note: null } });
    await audit(req, { action: 'gdpr_anonymise', entity: 'client', entityId: c.id, clientId: c.id, details: { documentsDeleted: c.documents.length } }, tx);
  });
  // Files are removed after the database commit so a failed transaction never loses documents.
  await Promise.all([...c.documents, ...c.scans].map((d) => fs.rm(path.join(config.storageDir, d.storageKey), { force: true })));
  res.json({ ok: true });
}));

/** Clients past the retention period (finished or archived, untouched for N years) — for the admin to review. */
gdprRouter.get('/retention', ah(async (_req, res) => {
  const { retentionYears } = await getRetention();
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - retentionYears);
  const items = await prisma.client.findMany({
    where: {
      anonymisedAt: null, updatedAt: { lt: cutoff },
      OR: [{ status: { in: ['COMPLETED', 'CANCELLED'] } }, { archivedAt: { not: null } }],
    },
    select: { id: true, reference: true, firstName: true, lastName: true, status: true, updatedAt: true, archivedAt: true },
    orderBy: { updatedAt: 'asc' },
    take: 500,
  });
  res.json({ retentionYears, cutoff, items });
}));

gdprRouter.put('/retention', ah(async (req, res) => {
  const v = retentionSettingsSchema.parse(req.body);
  await setSetting('retention', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'retention' });
  res.json(v);
}));
