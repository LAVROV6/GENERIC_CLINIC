import { Router } from 'express';
import archiver from 'archiver';
import { LANGUAGES, exportRequestSchema, pdfRequestSchema, type Language } from '@ivf/shared';
import { z } from 'zod';
import { ah, badRequest } from '../common/errors';
import { audit } from '../common/audit';
import { prisma } from '../db';
import { can, requirePermission } from '../auth/middleware';
import { renderClientPdf, reportFileName } from './pdf.service';
import { buildWorkbook } from '../exports/excel.service';
import { buildClientWhere } from '../clients/clients.service';

export const reportsRouter = Router();
reportsRouter.use(requirePermission('reports:export'));

const single = z.object({
  language: z.enum(LANGUAGES).default('fr'),
  template: z.enum(['itinerary', 'internal', 'appointments']).default('itinerary'),
});

reportsRouter.get('/clients/:id/pdf', ah(async (req, res) => {
  const { language, template } = single.parse(req.query);
  const c = await prisma.client.findUnique({ where: { id: req.params.id }, select: { id: true, reference: true, lastName: true } });
  if (!c) throw badRequest('client_not_found');
  const pdf = await renderClientPdf(c.id, { language, template, includePayments: can(req, 'payments:read') });
  await audit(req, { action: 'export_pdf', entity: 'client', entityId: c.id, clientId: c.id, details: { template, language } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${reportFileName(c.reference, c.lastName, template, language)}"`);
  res.end(pdf);
}));

/** Several or all clients → one ZIP containing one PDF per client. */
reportsRouter.post('/pdf/bulk', ah(async (req, res) => {
  const { clientIds, all, language, template } = pdfRequestSchema.parse(req.body);
  if (!all && !clientIds?.length) throw badRequest('no_clients_selected');
  const clients = await prisma.client.findMany({
    where: all ? { archivedAt: null } : { id: { in: clientIds } },
    select: { id: true, reference: true, lastName: true },
    orderBy: { reference: 'asc' },
  });
  if (!clients.length) throw badRequest('no_clients_selected');
  await audit(req, { action: 'export_pdf_bulk', entity: 'client', details: { count: clients.length, template, language } });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="client-reports_${template}_${language}_${stamp}.zip"`);
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (e) => res.destroy(e));
  zip.pipe(res);
  const includePayments = can(req, 'payments:read');
  for (const c of clients) {
    // Generated one at a time to keep memory use flat for large exports.
    const pdf = await renderClientPdf(c.id, { language: language as Language, template, includePayments });
    zip.append(pdf, { name: reportFileName(c.reference, c.lastName, template, language as Language) });
  }
  await zip.finalize();
}));

reportsRouter.post('/excel', ah(async (req, res) => {
  const body = exportRequestSchema.extend({ language: z.enum(LANGUAGES).default('fr') }).parse(req.body);
  const wb = await buildWorkbook({
    lang: body.language,
    clientIds: body.clientIds,
    filters: body.filters,
    scope: body.scope,
    includePayments: can(req, 'payments:read'),
  });
  const count = body.clientIds?.length ?? (await prisma.client.count({ where: buildClientWhere(body.filters ?? {}) }));
  await audit(req, { action: 'export_excel', entity: 'client', details: { count, scope: body.scope, filters: body.filters ?? null } });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="ivf-clients_${body.scope}_${stamp}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
