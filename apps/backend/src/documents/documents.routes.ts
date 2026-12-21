import { Router } from 'express';
import multer from 'multer';
import { DOCUMENT_CATEGORIES, documentMetaSchema, documentUpdateSchema } from '@ivf/shared';
import { ah, badRequest, forbidden, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { sha256 } from '../common/crypto';
import { config } from '../config';
import { prisma, type Prisma } from '../db';
import { can, requirePermission } from '../auth/middleware';
import { detectAllowedType, readDecrypted, safeFileName, saveEncrypted } from './storage';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

export const clientDocumentsRouter = Router({ mergeParams: true });
export const documentsRouter = Router();

const uploaderSel = { uploadedBy: { select: { id: true, name: true } } } as const;

async function storeUpload(req: Express.Request & { file?: Express.Multer.File }) {
  if (!req.file) throw badRequest('file_required');
  const mime = detectAllowedType(req.file.buffer, req.file.originalname);
  if (!mime) throw badRequest('unsupported_file_type');
  const storageKey = await saveEncrypted(req.file.buffer);
  return { storageKey, mimeType: mime, sizeBytes: req.file.size, sha256: sha256(req.file.buffer), originalName: safeFileName(req.file.originalname) };
}

clientDocumentsRouter.post('/:clientId/documents', requirePermission('documents:write'), upload.single('file'), ah(async (req, res) => {
  const clientId = req.params.clientId;
  const meta = documentMetaSchema.parse(req.body);
  if (meta.isConfidential && !can(req, 'documents:confidential')) throw forbidden();
  if (!(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) throw notFound('client');
  const stored = await storeUpload(req);
  const doc = await prisma.document.create({ data: { ...stored, ...meta, clientId, uploadedById: req.user!.id }, include: uploaderSel });
  await audit(req, { action: 'upload', entity: 'document', entityId: doc.id, clientId, details: { category: doc.category, size: doc.sizeBytes } });
  res.status(201).json(doc);
}));

async function loadAccessible(req: Express.Request, id: string) {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw notFound('document');
  if (doc.isConfidential && !can(req as never, 'documents:confidential')) throw notFound('document');
  return doc;
}

/** Replace: the new file supersedes the old one, which is kept (archived) for the audit trail. */
documentsRouter.post('/:id/replace', requirePermission('documents:write'), upload.single('file'), ah(async (req, res) => {
  const old = await loadAccessible(req, req.params.id);
  if (old.archivedAt) throw badRequest('document_archived');
  const stored = await storeUpload(req);
  const doc = await prisma.$transaction(async (tx) => {
    await tx.document.update({ where: { id: old.id }, data: { status: 'REPLACED', archivedAt: new Date() } });
    const created = await tx.document.create({
      data: { ...stored, clientId: old.clientId, category: old.category, isConfidential: old.isConfidential, notes: old.notes, replacesId: old.id, uploadedById: req.user!.id },
      include: uploaderSel,
    });
    await tx.flightBooking.updateMany({ where: { ticketDocumentId: old.id }, data: { ticketDocumentId: created.id } });
    await tx.accommodation.updateMany({ where: { documentId: old.id }, data: { documentId: created.id } });
    return created;
  });
  await audit(req, { action: 'replace', entity: 'document', entityId: doc.id, clientId: doc.clientId, details: { replaces: old.id } });
  res.status(201).json(doc);
}));

documentsRouter.get('/', requirePermission('documents:read'), ah(async (req, res) => {
  const { category, status, clientId } = req.query as Record<string, string | undefined>;
  const where: Prisma.DocumentWhereInput = { archivedAt: null, client: { archivedAt: null } };
  if (!can(req, 'documents:confidential')) where.isConfidential = false;
  if (category && (DOCUMENT_CATEGORIES as readonly string[]).includes(category)) where.category = category as never;
  if (status) where.status = status as never;
  if (clientId) where.clientId = clientId;
  res.json(await prisma.document.findMany({
    where,
    include: { ...uploaderSel, client: { select: { id: true, reference: true, firstName: true, lastName: true } } },
    orderBy: { createdAt: 'desc' },
    take: 1000,
  }));
}));

documentsRouter.get('/:id/download', requirePermission('documents:read'), ah(async (req, res) => {
  const doc = await loadAccessible(req, req.params.id);
  const buf = await readDecrypted(doc.storageKey);
  await audit(req, { action: 'download', entity: 'document', entityId: doc.id, clientId: doc.clientId });
  const inline = req.query.inline === '1';
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`);
  res.end(buf);
}));

documentsRouter.patch('/:id', requirePermission('documents:write'), ah(async (req, res) => {
  const doc = await loadAccessible(req, req.params.id);
  const data = documentUpdateSchema.parse(req.body);
  const updated = await prisma.document.update({ where: { id: doc.id }, data, include: uploaderSel });
  await audit(req, { action: 'update', entity: 'document', entityId: doc.id, clientId: doc.clientId, details: { fields: Object.keys(data) } });
  res.json(updated);
}));

/** Soft delete: the file stays encrypted on disk and the record stays for audit purposes. */
documentsRouter.delete('/:id', requirePermission('documents:write'), ah(async (req, res) => {
  const doc = await loadAccessible(req, req.params.id);
  await prisma.document.update({ where: { id: doc.id }, data: { archivedAt: new Date() } });
  await audit(req, { action: 'archive', entity: 'document', entityId: doc.id, clientId: doc.clientId });
  res.status(204).end();
}));
