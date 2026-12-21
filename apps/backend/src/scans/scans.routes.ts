import { Router, type Request } from 'express';
import multer from 'multer';
import { scanApplySchema, scanUploadSchema } from '@ivf/shared';
import { ah, badRequest, conflict, forbidden, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { sha256 } from '../common/crypto';
import { config } from '../config';
import { prisma, type Prisma } from '../db';
import { can, requirePermission } from '../auth/middleware';
import { detectAllowedType, readDecrypted, safeFileName, saveEncrypted } from '../documents/storage';
import { findDuplicates, nextReference, normalizedColumns, phoneFields } from '../clients/clients.service';
import { applyPathwayChecklist } from '../clients/checklists.service';
import { changedFields } from '../common/audit';
import { savePassport } from '../clients/passport';
import { queueScan, readResult, removeFile } from './scans.service';

/**
 * Scan intake: upload a scan (patient form, passport page, medical document) → details are extracted
 * in the background → a coordinator reviews them → "apply" files the scan as a client document and
 * saves the ticked details to a new or existing client. Nothing is written to a client before review.
 */
export const scansRouter = Router();
scansRouter.use(requirePermission('documents:write'));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });

const listSelect = {
  id: true, kind: true, status: true, clientId: true, documentId: true, originalName: true, mimeType: true, sizeBytes: true,
  isConfidential: true, engine: true, error: true, appliedAt: true, createdAt: true, updatedAt: true,
  client: { select: { id: true, reference: true, firstName: true, lastName: true } },
  createdBy: { select: { id: true, name: true } },
} as const;

async function loadScan(req: Request, id: string) {
  const scan = await prisma.documentScan.findUnique({ where: { id } });
  if (!scan || scan.status === 'DISCARDED') throw notFound('scan');
  if (scan.isConfidential && !can(req, 'documents:confidential')) throw notFound('scan');
  return scan;
}

scansRouter.post('/', upload.single('file'), ah(async (req, res) => {
  const meta = scanUploadSchema.parse(req.body);
  if (meta.isConfidential && !can(req, 'documents:confidential')) throw forbidden();
  if (!req.file) throw badRequest('file_required');
  const mime = detectAllowedType(req.file.buffer, req.file.originalname);
  if (!mime) throw badRequest('unsupported_file_type');
  if (meta.clientId && !(await prisma.client.findUnique({ where: { id: meta.clientId }, select: { id: true } }))) throw notFound('client');
  const storageKey = await saveEncrypted(req.file.buffer);
  const scan = await prisma.documentScan.create({
    data: {
      kind: meta.kind, clientId: meta.clientId ?? null, isConfidential: meta.isConfidential, storageKey, mimeType: mime,
      sizeBytes: req.file.size, sha256: sha256(req.file.buffer), originalName: safeFileName(req.file.originalname), createdById: req.user!.id,
    },
    select: listSelect,
  });
  await audit(req, { action: 'upload', entity: 'scan', entityId: scan.id, clientId: scan.clientId, details: { kind: scan.kind, size: scan.sizeBytes } });
  void queueScan(scan.id);
  res.status(201).json(scan);
}));

/** Scans waiting for review (default) or every scan still on file. */
scansRouter.get('/', ah(async (req, res) => {
  const { status = 'open', clientId } = req.query as Record<string, string | undefined>;
  const where: Prisma.DocumentScanWhereInput = { status: status === 'all' ? { not: 'DISCARDED' } : { in: ['PROCESSING', 'READY', 'FAILED'] } };
  if (!can(req, 'documents:confidential')) where.isConfidential = false;
  if (clientId) where.clientId = clientId;
  res.json(await prisma.documentScan.findMany({ where, select: listSelect, orderBy: { createdAt: 'desc' }, take: 200 }));
}));

scansRouter.get('/:id', ah(async (req, res) => {
  const scan = await loadScan(req, req.params.id);
  const result = readResult(scan.resultEncrypted);
  // Existing clients that look like the person on the scan (same rules as the duplicate check).
  let matches: Awaited<ReturnType<typeof findDuplicates>> = [];
  const c = result?.client;
  if (c && ((c.firstName && c.lastName) || c.email || c.phone)) {
    matches = await findDuplicates({
      firstName: c.firstName?.value, lastName: c.lastName?.value, email: c.email?.value, phone: c.phone?.value, whatsapp: c.whatsapp?.value,
      dateOfBirth: c.dateOfBirth ? new Date(c.dateOfBirth.value) : null,
    });
  }
  const full = await prisma.documentScan.findUnique({ where: { id: scan.id }, select: listSelect });
  res.json({ ...full, result, matches });
}));

scansRouter.get('/:id/file', ah(async (req, res) => {
  const scan = await loadScan(req, req.params.id);
  const buf = await readDecrypted(scan.storageKey);
  await audit(req, { action: 'download', entity: 'scan', entityId: scan.id, clientId: scan.clientId });
  res.setHeader('Content-Type', scan.mimeType);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(scan.originalName)}`);
  res.end(buf);
}));

scansRouter.post('/:id/retry', ah(async (req, res) => {
  const scan = await loadScan(req, req.params.id);
  if (!['FAILED', 'READY'].includes(scan.status)) throw badRequest('scan_not_retryable');
  await prisma.documentScan.update({ where: { id: scan.id }, data: { status: 'PROCESSING', error: null, resultEncrypted: null } });
  void queueScan(scan.id);
  res.json({ ok: true });
}));

scansRouter.post('/:id/apply', ah(async (req, res) => {
  const scan = await loadScan(req, req.params.id);
  if (scan.status === 'APPLIED') throw conflict('scan_already_applied');
  if (scan.status === 'PROCESSING') throw badRequest('scan_processing');
  const input = scanApplySchema.parse({ ...req.body, clientId: req.body?.newClient ? undefined : req.body?.clientId ?? scan.clientId ?? undefined });
  if ((input.newClient || input.clientUpdate || input.passport) && !can(req, 'clients:write')) throw forbidden();
  if (input.document.isConfidential && !can(req, 'documents:confidential')) throw forbidden();

  const out = await prisma.$transaction(async (tx) => {
    let clientId: string;
    if (input.newClient) {
      const { confirmDuplicate, ...rest } = input.newClient;
      const data = phoneFields(rest);
      const dups = await findDuplicates(data, undefined, tx);
      if (dups.length && !confirmDuplicate) throw conflict('possible_duplicate', dups);
      const reference = await nextReference(tx);
      const created = await tx.client.create({
        data: {
          ...data, reference, ...normalizedColumns(data),
          source: data.source ?? 'scan',
          journeyStage: data.status === 'ENQUIRY' ? 'NEW_ENQUIRY' : 'REGISTERED',
          assignedCoordinatorId: data.assignedCoordinatorId ?? req.user!.id,
        },
      });
      await tx.clientJourneyEvent.create({ data: { clientId: created.id, toStage: created.journeyStage, changedById: req.user!.id } });
      if (created.treatmentPathway) await applyPathwayChecklist(tx, created.id, created.treatmentPathway, req.user!.id);
      await audit(req, { action: 'create', entity: 'client', entityId: created.id, clientId: created.id, details: { reference, fromScan: scan.id, duplicateOverride: dups.length > 0 } }, tx);
      clientId = created.id;
    } else {
      clientId = input.clientId!;
      const before = await tx.client.findUnique({ where: { id: clientId } });
      if (!before) throw notFound('client');
      if (before.anonymisedAt) throw badRequest('client_anonymised');
      if (input.clientUpdate && Object.keys(input.clientUpdate).length) {
        const upd = phoneFields(input.clientUpdate);
        await tx.client.update({ where: { id: clientId }, data: { ...upd, ...normalizedColumns({ ...before, ...upd }) } });
        await audit(req, { action: 'update', entity: 'client', entityId: clientId, clientId, details: { fields: changedFields(before, upd), fromScan: scan.id } }, tx);
      }
    }
    // The scanned file becomes the client's document (same encrypted file, no copy).
    const doc = await tx.document.create({
      data: {
        clientId, category: input.document.category, notes: input.document.notes ?? null, isConfidential: input.document.isConfidential,
        storageKey: scan.storageKey, mimeType: scan.mimeType, sizeBytes: scan.sizeBytes, sha256: scan.sha256, originalName: scan.originalName,
        uploadedById: req.user!.id,
      },
    });
    if (input.passport) {
      await savePassport(tx, clientId, { ...input.passport, sourceDocumentId: doc.id }, req.user!.id);
      await audit(req, { action: 'update', entity: 'passport', entityId: clientId, clientId, details: { fromScan: scan.id, mrzVerified: input.passport.mrzVerified } }, tx);
    }
    // Extracted text is no longer needed once the details are filed: drop it (data minimisation).
    await tx.documentScan.update({ where: { id: scan.id }, data: { status: 'APPLIED', clientId, documentId: doc.id, appliedAt: new Date(), resultEncrypted: null } });
    await audit(req, { action: 'apply', entity: 'scan', entityId: scan.id, clientId, details: { category: doc.category, newClient: Boolean(input.newClient), passport: Boolean(input.passport) } }, tx);
    return { clientId, documentId: doc.id };
  });
  res.json(out);
}));

/** Discard: the file is deleted from disk straight away (it was never filed to a client). */
scansRouter.delete('/:id', ah(async (req, res) => {
  const scan = await loadScan(req, req.params.id);
  if (scan.status === 'APPLIED') throw badRequest('scan_already_applied');
  await prisma.documentScan.update({ where: { id: scan.id }, data: { status: 'DISCARDED', resultEncrypted: null } });
  await removeFile(scan.storageKey);
  await audit(req, { action: 'discard', entity: 'scan', entityId: scan.id, clientId: scan.clientId });
  res.status(204).end();
}));
