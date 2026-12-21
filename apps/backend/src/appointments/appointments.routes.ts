import { Router } from 'express';
import {
  APPOINTMENT_STATUSES, appointmentCreateSchema, appointmentRescheduleSchema, appointmentStatusSchema, appointmentUpdateSchema,
} from '@ivf/shared';
import { z } from 'zod';
import { ah, badRequest, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { assertNoConflict, endOf } from './appointments.service';
import { scheduleChecklistDueDates } from '../clients/checklists.service';

export const appointmentsRouter = Router();
const include = {
  client: { select: { id: true, reference: true, firstName: true, lastName: true, preferredLanguage: true } },
  doctor: true,
  location: true,
  treatmentType: true,
} satisfies Prisma.AppointmentInclude;

const listQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  doctorId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
});

appointmentsRouter.get('/', requirePermission('appointments:read'), ah(async (req, res) => {
  const q = listQuery.parse(req.query);
  const where: Prisma.AppointmentWhereInput = { client: { archivedAt: null } };
  if (q.from || q.to) where.startAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) };
  if (q.status) where.status = q.status;
  if (q.doctorId) where.doctorId = q.doctorId;
  if (q.locationId) where.locationId = q.locationId;
  if (q.clientId) where.clientId = q.clientId;
  if (q.q) {
    where.client = {
      archivedAt: null,
      OR: [
        { reference: { contains: q.q, mode: 'insensitive' } },
        { firstName: { contains: q.q, mode: 'insensitive' } },
        { lastName: { contains: q.q, mode: 'insensitive' } },
      ],
    };
  }
  res.json(await prisma.appointment.findMany({ where, include, orderBy: { startAt: 'asc' }, take: 2000 }));
}));

appointmentsRouter.get('/:id', requirePermission('appointments:read'), ah(async (req, res) => {
  const a = await prisma.appointment.findUnique({
    where: { id: req.params.id },
    include: { ...include, history: { include: { changedBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } } },
  });
  if (!a) throw notFound('appointment');
  res.json(a);
}));

appointmentsRouter.post('/', requirePermission('appointments:write'), ah(async (req, res) => {
  const d = appointmentCreateSchema.parse(req.body);
  const endAt = endOf(d.startAt, d.durationMinutes);
  const appt = await prisma.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: d.clientId }, select: { id: true, journeyStage: true } });
    if (!client) throw notFound('client');
    await assertNoConflict(tx, { doctorId: d.doctorId, locationId: d.locationId, startAt: d.startAt, endAt });
    // Never auto-confirmed: status is REQUESTED or PENDING_CONFIRMATION only.
    const a = await tx.appointment.create({ data: { ...d, endAt }, include });
    await tx.appointmentHistory.create({ data: { appointmentId: a.id, action: 'created', toStatus: a.status, newStartAt: a.startAt, changedById: req.user!.id } });
    if (['NEW_ENQUIRY', 'REGISTERED', 'TREATMENT_SELECTED'].includes(client.journeyStage)) {
      await tx.client.update({ where: { id: client.id }, data: { journeyStage: 'APPOINTMENT_REQUESTED', status: 'ACTIVE' } });
    }
    await scheduleChecklistDueDates(tx, d.clientId, a.startAt);
    await audit(req, { action: 'create', entity: 'appointment', entityId: a.id, clientId: d.clientId }, tx);
    return a;
  });
  res.status(201).json(appt);
}));

appointmentsRouter.patch('/:id', requirePermission('appointments:write'), ah(async (req, res) => {
  const d = appointmentUpdateSchema.parse(req.body);
  const a = await prisma.$transaction(async (tx) => {
    const before = await tx.appointment.findUnique({ where: { id: req.params.id } });
    if (!before) throw notFound('appointment');
    const doctorId = d.doctorId === undefined ? before.doctorId : d.doctorId;
    const locationId = d.locationId === undefined ? before.locationId : d.locationId;
    if (doctorId !== before.doctorId || locationId !== before.locationId) {
      await assertNoConflict(tx, { doctorId, locationId, startAt: before.startAt, endAt: before.endAt, excludeId: before.id });
    }
    const updated = await tx.appointment.update({ where: { id: before.id }, data: d, include });
    await tx.appointmentHistory.create({ data: { appointmentId: before.id, action: 'updated', note: Object.keys(d).join(', '), changedById: req.user!.id } });
    await audit(req, { action: 'update', entity: 'appointment', entityId: before.id, clientId: before.clientId, details: { fields: Object.keys(d) } }, tx);
    return updated;
  });
  res.json(a);
}));

appointmentsRouter.post('/:id/reschedule', requirePermission('appointments:write'), ah(async (req, res) => {
  const d = appointmentRescheduleSchema.parse(req.body);
  const a = await prisma.$transaction(async (tx) => {
    const before = await tx.appointment.findUnique({ where: { id: req.params.id } });
    if (!before) throw notFound('appointment');
    if (['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(before.status)) throw badRequest('appointment_closed');
    const duration = d.durationMinutes ?? before.durationMinutes;
    const endAt = endOf(d.startAt, duration);
    await assertNoConflict(tx, { doctorId: before.doctorId, locationId: before.locationId, startAt: d.startAt, endAt, excludeId: before.id });
    // A rescheduled appointment needs to be re-confirmed.
    const updated = await tx.appointment.update({
      where: { id: before.id },
      data: { startAt: d.startAt, endAt, durationMinutes: duration, status: 'RESCHEDULED', confirmedAt: null },
      include,
    });
    await tx.appointmentHistory.create({
      data: { appointmentId: before.id, action: 'rescheduled', fromStatus: before.status, toStatus: 'RESCHEDULED', previousStartAt: before.startAt, newStartAt: d.startAt, note: d.note, changedById: req.user!.id },
    });
    await audit(req, { action: 'reschedule', entity: 'appointment', entityId: before.id, clientId: before.clientId }, tx);
    return updated;
  });
  res.json(a);
}));

appointmentsRouter.post('/:id/status', requirePermission('appointments:write'), ah(async (req, res) => {
  const { status, note } = appointmentStatusSchema.parse(req.body);
  if (status === 'RESCHEDULED') throw badRequest('use_reschedule_endpoint');
  const a = await prisma.$transaction(async (tx) => {
    const before = await tx.appointment.findUnique({ where: { id: req.params.id } });
    if (!before) throw notFound('appointment');
    // Re-activating a cancelled slot must not create a double booking.
    if (['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(before.status) && ['REQUESTED', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(status)) {
      await assertNoConflict(tx, { doctorId: before.doctorId, locationId: before.locationId, startAt: before.startAt, endAt: before.endAt, excludeId: before.id });
    }
    const updated = await tx.appointment.update({
      where: { id: before.id },
      data: {
        status,
        confirmedAt: status === 'CONFIRMED' ? new Date() : before.confirmedAt,
        cancellationReason: status === 'CANCELLED' ? note ?? null : before.cancellationReason,
      },
      include,
    });
    await tx.appointmentHistory.create({ data: { appointmentId: before.id, action: 'status_changed', fromStatus: before.status, toStatus: status, note, changedById: req.user!.id } });
    if (status === 'CONFIRMED') {
      await tx.client.updateMany({
        where: { id: before.clientId, journeyStage: { in: ['NEW_ENQUIRY', 'REGISTERED', 'TREATMENT_SELECTED', 'APPOINTMENT_REQUESTED'] } },
        data: { journeyStage: 'APPOINTMENT_CONFIRMED' },
      });
    }
    await audit(req, { action: 'status_change', entity: 'appointment', entityId: before.id, clientId: before.clientId, details: { from: before.status, to: status } }, tx);
    return updated;
  });
  res.json(a);
}));
