import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ah, badRequest, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { findDuplicates, nextReference, normalizedColumns } from '../clients/clients.service';
import { autoMap, buildImportTemplate, IMPORT_FIELDS, readSheet, summarize, validateRows, type Mapping } from './import.service';

export const importRouter = Router();
importRouter.use(requirePermission('import:run'));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

importRouter.get('/template', ah(async (_req, res) => {
  const wb = await buildImportTemplate();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="client-import-template.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

/** Step 1: upload → parsed rows + suggested column mapping + validation & duplicate preview. Nothing is saved to clients. */
importRouter.post('/preview', upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw badRequest('file_required');
  if (!/\.xlsx$/i.test(req.file.originalname)) throw badRequest('unsupported_file_type');
  const { headers, rows } = await readSheet(req.file.buffer);
  const mapping = autoMap(headers);
  const preview = await validateRows(rows, mapping);
  const job = await prisma.importJob.create({
    data: { fileName: req.file.originalname.slice(0, 200), mapping: mapping as Prisma.InputJsonValue, rows: rows as Prisma.InputJsonValue, createdById: req.user!.id },
  });
  await audit(req, { action: 'import_preview', entity: 'import_job', entityId: job.id, details: { rows: rows.length } });
  res.json({ jobId: job.id, headers, mapping, fields: IMPORT_FIELDS, rows: preview, summary: summarize(preview) });
}));

/** Step 2 (optional): change the column mapping and re-validate. */
importRouter.post('/:id/remap', ah(async (req, res) => {
  const job = await prisma.importJob.findUnique({ where: { id: req.params.id } });
  if (!job || job.status !== 'PREVIEW') throw notFound('import');
  const mapping = z.record(z.enum(IMPORT_FIELDS), z.string().max(200)).parse(req.body.mapping) as Mapping;
  const rows = job.rows as Record<string, string>[];
  const preview = await validateRows(rows, mapping);
  await prisma.importJob.update({ where: { id: job.id }, data: { mapping: mapping as Prisma.InputJsonValue } });
  res.json({ jobId: job.id, mapping, rows: preview, summary: summarize(preview) });
}));

/**
 * Step 3: explicit confirmation. Only the selected, valid rows are created as NEW clients.
 * Existing clients are never updated or overwritten. Rows flagged as possible duplicates are
 * skipped unless their index is also listed in allowDuplicates.
 */
importRouter.post('/:id/commit', ah(async (req, res) => {
  const body = z.object({ rows: z.array(z.number().int().min(0)).min(1), allowDuplicates: z.array(z.number().int().min(0)).default([]) }).parse(req.body);
  const job = await prisma.importJob.findUnique({ where: { id: req.params.id } });
  if (!job || job.status !== 'PREVIEW') throw notFound('import');
  const preview = await validateRows(job.rows as Record<string, string>[], job.mapping as Mapping);
  const selected = new Set(body.rows);
  const allowDup = new Set(body.allowDuplicates);
  const created: string[] = [];
  const skipped: { index: number; reason: string }[] = [];

  for (const row of preview) {
    if (!selected.has(row.index)) continue;
    if (row.errors.length) { skipped.push({ index: row.index, reason: 'invalid' }); continue; }
    const isDup = row.duplicates.length > 0 || row.inFileDuplicateOf !== null;
    if (isDup && !allowDup.has(row.index)) { skipped.push({ index: row.index, reason: 'duplicate' }); continue; }
    const d = row.data as Record<string, unknown> & { firstName: string; lastName: string };
    const id = await prisma.$transaction(async (tx) => {
      // Re-check at commit time: another coordinator may have created the client meanwhile.
      if (!allowDup.has(row.index) && (await findDuplicates(d as never, undefined, tx)).length) return null;
      const reference = await nextReference(tx);
      const c = await tx.client.create({
        data: {
          ...(d as object),
          reference,
          ...normalizedColumns(d as never),
          assignedCoordinatorId: req.user!.id,
          journeyStage: d.status === 'ENQUIRY' ? 'NEW_ENQUIRY' : 'REGISTERED',
        } as Prisma.ClientUncheckedCreateInput,
      });
      await tx.clientJourneyEvent.create({ data: { clientId: c.id, toStage: c.journeyStage, changedById: req.user!.id, note: `Import: ${job.fileName}` } });
      return c.id;
    });
    if (id) created.push(id); else skipped.push({ index: row.index, reason: 'duplicate' });
  }
  const summary = { created: created.length, skipped };
  await prisma.importJob.update({ where: { id: job.id }, data: { status: 'COMMITTED', summary: summary as Prisma.InputJsonValue } });
  await audit(req, { action: 'import_commit', entity: 'import_job', entityId: job.id, details: { created: created.length, skipped: skipped.length } });
  res.json(summary);
}));
