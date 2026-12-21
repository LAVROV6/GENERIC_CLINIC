import { Router } from 'express';
import { quoteSchema, quoteTotal } from '@ivf/shared';
import { ah, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { nextQuoteNumber, renderQuotePdf } from './quotes.service';

/** Quotes & invoices for a client: /clients/:clientId/quotes — administrative documents, no payment processing. */
export const quotesRouter = Router({ mergeParams: true });
const base = '/:clientId/quotes';

quotesRouter.get(base, requirePermission('payments:read'), ah(async (req, res) => {
  res.json(await prisma.quote.findMany({ where: { clientId: req.params.clientId }, orderBy: { createdAt: 'desc' } }));
}));

quotesRouter.post(base, requirePermission('payments:write'), ah(async (req, res) => {
  const clientId = req.params.clientId;
  const d = quoteSchema.parse(req.body);
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, preferredLanguage: true } });
  if (!client) throw notFound('client');
  const q = await prisma.$transaction(async (tx) => {
    const number = await nextQuoteNumber(tx, d.kind);
    return tx.quote.create({
      data: {
        clientId, number, kind: d.kind, status: d.status, language: d.language, currency: d.currency,
        items: d.items as Prisma.InputJsonValue, discount: d.discount, total: quoteTotal(d.items, d.discount).total,
        issueDate: d.issueDate ?? new Date(), dueDate: d.dueDate ?? null, notes: d.notes ?? null, createdById: req.user!.id,
      },
    });
  });
  await audit(req, { action: 'create', entity: 'quote', entityId: q.id, clientId, details: { number: q.number, total: Number(q.total) } });
  res.status(201).json(q);
}));

quotesRouter.patch(`${base}/:id`, requirePermission('payments:write'), ah(async (req, res) => {
  const { clientId, id } = req.params;
  const before = await prisma.quote.findFirst({ where: { id, clientId } });
  if (!before) throw notFound('quote');
  const d = quoteSchema.partial().parse(req.body);
  const items = (d.items ?? before.items) as { quantity: number; unitPrice: number }[];
  const discount = d.discount ?? Number(before.discount);
  const { kind: _kind, issueDate, ...rest } = d; // the number belongs to the kind; create a new document to change it
  const q = await prisma.quote.update({
    where: { id },
    data: { ...rest, ...(issueDate ? { issueDate } : {}), items: items as Prisma.InputJsonValue, discount, total: quoteTotal(items, discount).total },
  });
  await audit(req, { action: 'update', entity: 'quote', entityId: id, clientId, details: { fields: Object.keys(d) } });
  res.json(q);
}));

/** Turn an accepted quote into an invoice (new INV- number; the quote stays on file). */
quotesRouter.post(`${base}/:id/invoice`, requirePermission('payments:write'), ah(async (req, res) => {
  const { clientId, id } = req.params;
  const src = await prisma.quote.findFirst({ where: { id, clientId } });
  if (!src) throw notFound('quote');
  const inv = await prisma.$transaction(async (tx) => {
    const number = await nextQuoteNumber(tx, 'INVOICE');
    await tx.quote.update({ where: { id }, data: { status: 'ACCEPTED' } });
    return tx.quote.create({
      data: {
        clientId, number, kind: 'INVOICE', status: 'SENT', language: src.language, currency: src.currency, items: src.items as Prisma.InputJsonValue,
        discount: src.discount, total: src.total, issueDate: new Date(), notes: src.notes, createdById: req.user!.id,
      },
    });
  });
  await audit(req, { action: 'create_invoice', entity: 'quote', entityId: inv.id, clientId, details: { from: src.number, number: inv.number } });
  res.status(201).json(inv);
}));

quotesRouter.get(`${base}/:id/pdf`, requirePermission('payments:read'), ah(async (req, res) => {
  const { pdf, fileName } = await renderQuotePdf(req.params.id, req.params.clientId);
  await audit(req, { action: 'export_pdf', entity: 'quote', entityId: req.params.id, clientId: req.params.clientId });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${fileName}"`);
  res.end(pdf);
}));
