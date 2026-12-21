import { Router } from 'express';
import {
  clientCreateSchema, clientListQuerySchema, clientUpdateSchema, clinicalNoteSchema, copyTravelSchema, journeyUpdateSchema, partnerLinkSchema,
} from '@ivf/shared';
import { applyPathwayChecklist } from './checklists.service';
import { ah, badRequest, conflict, notFound } from '../common/errors';
import { audit, changedFields } from '../common/audit';
import { decryptText, encryptText } from '../common/crypto';
import { prisma } from '../db';
import { can, requirePermission } from '../auth/middleware';
import {
  buildClientWhere, clientListInclude, clientReadiness, findDuplicates, nextReference, normalizedColumns, phoneFields,
} from './clients.service';

export const clientsRouter = Router();

clientsRouter.get('/', requirePermission('clients:read'), ah(async (req, res) => {
  const q = clientListQuerySchema.parse(req.query);
  const where = buildClientWhere(q);
  const [total, items] = await Promise.all([
    prisma.client.count({ where }),
    prisma.client.findMany({
      where,
      include: clientListInclude,
      orderBy: { [q.sort]: q.dir },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items });
}));

/** Check for duplicates before saving (used live by the registration form). */
clientsRouter.post('/check-duplicates', requirePermission('clients:read'), ah(async (req, res) => {
  const data = clientUpdateSchema.parse(req.body);
  const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : undefined;
  res.json(await findDuplicates(data, excludeId));
}));

clientsRouter.post('/', requirePermission('clients:write'), ah(async (req, res) => {
  const { confirmDuplicate, ...input } = clientCreateSchema.parse(req.body);
  const data = phoneFields(input);
  const client = await prisma.$transaction(async (tx) => {
    const dups = await findDuplicates(data, undefined, tx);
    if (dups.length && !confirmDuplicate) throw conflict('possible_duplicate', dups);
    const reference = await nextReference(tx);
    const created = await tx.client.create({
      data: {
        ...data,
        reference,
        ...normalizedColumns(data),
        journeyStage: data.status === 'ENQUIRY' ? 'NEW_ENQUIRY' : 'REGISTERED',
        assignedCoordinatorId: data.assignedCoordinatorId ?? req.user!.id,
      },
    });
    await tx.clientJourneyEvent.create({ data: { clientId: created.id, toStage: created.journeyStage, changedById: req.user!.id } });
    if (created.treatmentPathway) await applyPathwayChecklist(tx, created.id, created.treatmentPathway, req.user!.id);
    await audit(req, { action: 'create', entity: 'client', entityId: created.id, clientId: created.id, details: { reference, duplicateOverride: dups.length > 0 } }, tx);
    return created;
  });
  res.status(201).json(client);
}));

clientsRouter.get('/:id', requirePermission('clients:read'), ah(async (req, res) => {
  const id = req.params.id;
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      ...clientListInclude,
      appointments: { include: { doctor: true, location: true, treatmentType: true }, orderBy: { startAt: 'asc' } },
      flights: { include: { departureCountry: true }, orderBy: [{ direction: 'asc' }, { departureAt: 'asc' }] },
      accommodations: { orderBy: { checkIn: 'asc' } },
      transfers: { orderBy: { pickupAt: 'asc' } },
      documents: {
        where: { archivedAt: null, ...(can(req, 'documents:confidential') ? {} : { isConfidential: false }) },
        include: { uploadedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      },
      tasks: { include: { assignedTo: { select: { id: true, name: true } } }, orderBy: [{ status: 'asc' }, { dueDate: 'asc' }] },
      communications: { include: { createdBy: { select: { id: true, name: true } } }, orderBy: { occurredAt: 'desc' } },
      journeyEvents: { include: { changedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } },
      payments: can(req, 'payments:read') ? { orderBy: { createdAt: 'desc' } } : false,
      quotes: can(req, 'payments:read') ? { orderBy: { createdAt: 'desc' } } : false,
      partner: { select: { id: true, reference: true, firstName: true, lastName: true, archivedAt: true } },
    },
  });
  if (!client) throw notFound('client');
  if (!can(req, 'documents:read')) (client as { documents: unknown[] }).documents = [];
  const readiness = await clientReadiness(id);
  await audit(req, { action: 'view', entity: 'client', entityId: id, clientId: id });
  res.json({ ...client, readiness });
}));

clientsRouter.patch('/:id', requirePermission('clients:write'), ah(async (req, res) => {
  const id = req.params.id;
  const input = phoneFields(clientUpdateSchema.parse(req.body));
  const before = await prisma.client.findUnique({ where: { id } });
  if (!before) throw notFound('client');
  const merged = { ...before, ...input };
  if (before.anonymisedAt) throw badRequest('client_anonymised');
  const updated = await prisma.client.update({ where: { id }, data: { ...input, ...normalizedColumns(merged) } });
  if (updated.treatmentPathway && updated.treatmentPathway !== before.treatmentPathway) {
    await applyPathwayChecklist(prisma, id, updated.treatmentPathway, req.user!.id);
  }
  await audit(req, { action: 'update', entity: 'client', entityId: id, clientId: id, details: { fields: changedFields(before, input) } });
  res.json(updated);
}));

clientsRouter.post('/:id/archive', requirePermission('clients:archive'), ah(async (req, res) => {
  const c = await prisma.client.update({ where: { id: req.params.id }, data: { archivedAt: new Date() } });
  await audit(req, { action: 'archive', entity: 'client', entityId: c.id, clientId: c.id });
  res.json(c);
}));
clientsRouter.post('/:id/unarchive', requirePermission('clients:archive'), ah(async (req, res) => {
  const c = await prisma.client.update({ where: { id: req.params.id }, data: { archivedAt: null } });
  await audit(req, { action: 'unarchive', entity: 'client', entityId: c.id, clientId: c.id });
  res.json(c);
}));

clientsRouter.get('/:id/readiness', requirePermission('clients:read'), ah(async (req, res) => {
  res.json(await clientReadiness(req.params.id));
}));

// Journey: the coordinator moves stages manually; any stage can be set (no forced sequence).
clientsRouter.post('/:id/journey', requirePermission('clients:write'), ah(async (req, res) => {
  const { stage, note } = journeyUpdateSchema.parse(req.body);
  const id = req.params.id;
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.client.findUnique({ where: { id }, select: { journeyStage: true, status: true } });
    if (!before) throw notFound('client');
    const status = stage === 'COMPLETED' ? 'COMPLETED' : before.status === 'ENQUIRY' && stage !== 'NEW_ENQUIRY' ? 'ACTIVE' : before.status;
    const c = await tx.client.update({ where: { id }, data: { journeyStage: stage, status } });
    await tx.clientJourneyEvent.create({ data: { clientId: id, fromStage: before.journeyStage, toStage: stage, note, changedById: req.user!.id } });
    await audit(req, { action: 'journey_change', entity: 'client', entityId: id, clientId: id, details: { from: before.journeyStage, to: stage } }, tx);
    return c;
  });
  res.json(result);
}));

// Clinical notes — isolated from general coordinator access, encrypted at rest.
clientsRouter.get('/:id/clinical-notes', requirePermission('clinical:read'), ah(async (req, res) => {
  const notes = await prisma.clinicalNote.findMany({
    where: { clientId: req.params.id },
    include: { author: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  await audit(req, { action: 'view', entity: 'clinical_note', clientId: req.params.id });
  res.json(notes.map(({ bodyEncrypted, ...n }) => ({ ...n, body: decryptText(bodyEncrypted) })));
}));
clientsRouter.post('/:id/clinical-notes', requirePermission('clinical:write'), ah(async (req, res) => {
  const { body } = clinicalNoteSchema.parse(req.body);
  const note = await prisma.clinicalNote.create({ data: { clientId: req.params.id, bodyEncrypted: encryptText(body), authorId: req.user!.id } });
  await audit(req, { action: 'create', entity: 'clinical_note', entityId: note.id, clientId: req.params.id });
  res.status(201).json({ id: note.id, createdAt: note.createdAt });
}));

// Re-apply the pathway checklist (e.g. after the admin edited the checklist).
clientsRouter.post('/:id/checklist', requirePermission('tasks:write'), ah(async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id }, select: { id: true, treatmentPathway: true } });
  if (!c) throw notFound('client');
  if (!c.treatmentPathway) throw badRequest('no_pathway');
  const created = await applyPathwayChecklist(prisma, c.id, c.treatmentPathway, req.user!.id);
  await audit(req, { action: 'apply_checklist', entity: 'client', entityId: c.id, clientId: c.id, details: { created } });
  res.json({ created });
}));

// ── Partners (couples): the link is always kept on both records ──
clientsRouter.post('/:id/partner', requirePermission('clients:write'), ah(async (req, res) => {
  const { partnerId } = partnerLinkSchema.parse(req.body);
  const id = req.params.id;
  if (partnerId === id) throw badRequest('cannot_link_self');
  await prisma.$transaction(async (tx) => {
    const both = await tx.client.findMany({ where: { id: { in: [id, partnerId] } }, select: { id: true, partnerId: true } });
    if (both.length !== 2) throw notFound('client');
    // Release any previous links of either client
    const previous = both.map((b) => b.partnerId).filter((p): p is string => !!p && p !== id && p !== partnerId);
    await tx.client.updateMany({ where: { id: { in: [id, partnerId, ...previous] } }, data: { partnerId: null } });
    await tx.client.update({ where: { id }, data: { partnerId } });
    await tx.client.update({ where: { id: partnerId }, data: { partnerId: id } });
    await audit(req, { action: 'link_partner', entity: 'client', entityId: id, clientId: id, details: { partnerId } }, tx);
  });
  res.json({ ok: true });
}));

clientsRouter.delete('/:id/partner', requirePermission('clients:write'), ah(async (req, res) => {
  const c = await prisma.client.findUnique({ where: { id: req.params.id }, select: { id: true, partnerId: true } });
  if (!c) throw notFound('client');
  await prisma.client.updateMany({ where: { id: { in: [c.id, ...(c.partnerId ? [c.partnerId] : [])] } }, data: { partnerId: null } });
  await audit(req, { action: 'unlink_partner', entity: 'client', entityId: c.id, clientId: c.id, details: { partnerId: c.partnerId } });
  res.status(204).end();
}));

/** Copies flights / accommodation / transfers to the linked partner (skipping ones already there). */
clientsRouter.post('/:id/partner/copy-travel', requirePermission('travel:write'), ah(async (req, res) => {
  const opts = copyTravelSchema.parse(req.body);
  const src = await prisma.client.findUnique({
    where: { id: req.params.id },
    include: { flights: true, accommodations: true, transfers: true },
  });
  if (!src) throw notFound('client');
  if (!src.partnerId) throw badRequest('no_partner');
  const dst = await prisma.client.findUniqueOrThrow({ where: { id: src.partnerId }, include: { flights: true, accommodations: true, transfers: true } });
  const same = (a?: Date | null, b?: Date | null) => (a?.getTime() ?? 0) === (b?.getTime() ?? 0);
  const strip = <T extends { id: string; clientId: string; createdAt: Date; updatedAt: Date }>({ id: _i, clientId: _c, createdAt: _a, updatedAt: _u, ...rest }: T) => rest;
  const copied = { flights: 0, accommodation: 0, transfers: 0 };
  await prisma.$transaction(async (tx) => {
    if (opts.flights) for (const f of src.flights) {
      if (dst.flights.some((d) => d.flightNumber === f.flightNumber && same(d.departureAt, f.departureAt))) continue;
      // Ticket and booking reference are personal to each passenger.
      await tx.flightBooking.create({ data: { ...strip(f), clientId: dst.id, ticketDocumentId: null, bookingReference: f.bookingReference } });
      copied.flights++;
    }
    if (opts.accommodation) for (const a of src.accommodations) {
      if (dst.accommodations.some((d) => d.name === a.name && same(d.checkIn, a.checkIn))) continue;
      await tx.accommodation.create({ data: { ...strip(a), clientId: dst.id, documentId: null } });
      copied.accommodation++;
    }
    if (opts.transfers) for (const t of src.transfers) {
      if (dst.transfers.some((d) => d.type === t.type && same(d.pickupAt, t.pickupAt))) continue;
      await tx.airportTransfer.create({ data: { ...strip(t), clientId: dst.id } });
      copied.transfers++;
    }
    await audit(req, { action: 'copy_travel_to_partner', entity: 'client', entityId: src.id, clientId: dst.id, details: copied }, tx);
  });
  res.json(copied);
}));
