import { Router } from 'express';
import { communicationSchema, communicationUpdateSchema, whatsappLink, formatPhoneInternational, whatsappSendSchema } from '@ivf/shared';
import { fillTemplate, templateVariables } from './templates.service';
import { sendWhatsAppText, whatsappConfigured, WhatsAppError } from '../notifications/whatsapp';
import { z } from 'zod';
import { ah, badRequest, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';

export const clientCommunicationsRouter = Router({ mergeParams: true });
export const communicationsRouter = Router();
const include = { createdBy: { select: { id: true, name: true } } } as const;

clientCommunicationsRouter.post('/:clientId/communications', requirePermission('communications:write'), ah(async (req, res) => {
  const clientId = req.params.clientId;
  const d = communicationSchema.parse(req.body);
  if (!(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) throw notFound('client');
  const log = await prisma.communicationLog.create({ data: { ...d, clientId, createdById: req.user!.id }, include });
  await audit(req, { action: 'create', entity: 'communication_log', entityId: log.id, clientId });
  res.status(201).json(log);
}));

clientCommunicationsRouter.patch('/:clientId/communications/:id', requirePermission('communications:write'), ah(async (req, res) => {
  const { clientId, id } = req.params;
  const before = await prisma.communicationLog.findFirst({ where: { id, clientId } });
  if (!before) throw notFound('communication');
  const { followUpDone, ...d } = communicationUpdateSchema.parse(req.body);
  const log = await prisma.communicationLog.update({
    where: { id },
    data: { ...d, ...(followUpDone === undefined ? {} : { followUpDoneAt: followUpDone ? new Date() : null }) },
    include,
  });
  await audit(req, { action: 'update', entity: 'communication_log', entityId: id, clientId });
  res.json(log);
}));

communicationsRouter.get('/', requirePermission('communications:read'), ah(async (req, res) => {
  const { followUp, channel } = req.query as Record<string, string | undefined>;
  const where: Prisma.CommunicationLogWhereInput = { client: { archivedAt: null } };
  if (followUp === 'open') Object.assign(where, { followUpRequired: true, followUpDoneAt: null });
  if (channel) where.channel = channel as never;
  res.json(await prisma.communicationLog.findMany({
    where,
    include: { ...include, client: { select: { id: true, reference: true, firstName: true, lastName: true } } },
    orderBy: followUp === 'open' ? { nextFollowUpAt: { sort: 'asc', nulls: 'last' } } : { occurredAt: 'desc' },
    take: 1000,
  }));
}));

/**
 * Fills a message template for a client and returns ready-to-use WhatsApp / e-mail links.
 * Nothing is sent automatically: the coordinator opens the link and sends it themselves.
 */
communicationsRouter.get('/render', requirePermission('communications:read'), ah(async (req, res) => {
  const q = z.object({ clientId: z.string().uuid(), templateId: z.string().uuid() }).parse(req.query);
  const tpl = await prisma.messageTemplate.findUnique({ where: { id: q.templateId } });
  if (!tpl) throw notFound('template');
  const { client, vars } = await templateVariables(q.clientId, tpl.language);
  const body = fillTemplate(tpl.body, vars);
  const subject = tpl.subject ? fillTemplate(tpl.subject, vars) : '';
  res.json({
    language: tpl.language,
    subject,
    body,
    whatsappUrl: whatsappLink(client.whatsapp ?? client.phone, body),
    mailtoUrl: client.email ? `mailto:${client.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null,
    phone: formatPhoneInternational(client.whatsapp ?? client.phone),
    whatsappApi: whatsappConfigured() && !!(client.whatsapp ?? client.phone),
  });
}));

/**
 * Sends a message through the WhatsApp Business API and logs it in the client's history.
 * Free text is only delivered within 24 h of the client's last message (Meta rule).
 */
communicationsRouter.post('/whatsapp/send', requirePermission('communications:write'), ah(async (req, res) => {
  const { clientId, body, category } = whatsappSendSchema.parse(req.body);
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, whatsapp: true, phone: true, preferredLanguage: true } });
  if (!client) throw notFound('client');
  const phone = client.whatsapp ?? client.phone;
  if (!phone) throw badRequest('no_phone');
  let wamid: string;
  try {
    wamid = await sendWhatsAppText(phone, body);
  } catch (e) {
    if (e instanceof WhatsAppError) throw badRequest(e.code);
    throw e;
  }
  const log = await prisma.communicationLog.create({
    data: { clientId, channel: 'WHATSAPP', language: client.preferredLanguage, category, summary: body, externalId: wamid, createdById: req.user!.id },
    include,
  });
  await audit(req, { action: 'whatsapp_sent', entity: 'communication_log', entityId: log.id, clientId });
  res.status(201).json(log);
}));
