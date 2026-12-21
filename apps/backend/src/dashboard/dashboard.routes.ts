import { Router } from 'express';
import { ah } from '../common/errors';
import { prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { getClinicSettings } from '../settings/settings.service';
import { computePendingActions } from '../tasks/pending.service';

export const dashboardRouter = Router();
const clientSel = { select: { id: true, reference: true, firstName: true, lastName: true, preferredLanguage: true } };

dashboardRouter.get('/', requirePermission('clients:read'), ah(async (_req, res) => {
  const { upcomingWindowDays } = await getClinicSettings();
  const now = new Date();
  const until = new Date(now.getTime() + upcomingWindowDays * 86_400_000);
  const live = { archivedAt: null };
  const activeClient = { archivedAt: null, status: { notIn: ['CANCELLED', 'COMPLETED'] as never[] } };
  const awaitingAccommodationWhere = {
    ...activeClient,
    accommodationRequired: true,
    appointments: { some: { status: { in: ['REQUESTED', 'PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED'] as never[] }, startAt: { gte: now } } },
    accommodations: { none: { status: 'CONFIRMED' as const } },
  };
  const followUpWhere = {
    ...activeClient,
    OR: [{ needsFollowUp: true }, { communications: { some: { followUpRequired: true, followUpDoneAt: null } } }],
  };

  const [
    totalClients, newEnquiries, upcomingAppointments, confirmedAppointments, pendingConfirmations,
    confirmedFlights, flightsAwaiting, awaitingAccommodation, upcomingArrivals, upcomingDepartures, followUps, overdueTasks,
    recentClients, nextAppointments, arrivals, departures, pending,
  ] = await Promise.all([
    prisma.client.count({ where: live }),
    prisma.client.count({ where: { ...live, status: 'ENQUIRY' } }),
    prisma.appointment.count({ where: { client: live, startAt: { gte: now, lte: until }, status: { notIn: ['CANCELLED', 'NO_SHOW', 'COMPLETED'] } } }),
    prisma.appointment.count({ where: { client: live, startAt: { gte: now }, status: 'CONFIRMED' } }),
    prisma.appointment.count({ where: { client: live, startAt: { gte: now }, status: { in: ['REQUESTED', 'PENDING_CONFIRMATION', 'RESCHEDULED'] } } }),
    prisma.flightBooking.count({ where: { client: live, status: 'CONFIRMED', OR: [{ departureAt: { gte: now } }, { departureAt: null }] } }),
    prisma.flightBooking.count({ where: { client: live, status: { in: ['BOOKING_PENDING', 'BOOKED', 'CHANGED'] } } }),
    prisma.client.count({ where: awaitingAccommodationWhere }),
    prisma.flightBooking.count({ where: { client: live, direction: 'OUTBOUND', status: { not: 'CANCELLED' }, arrivalAt: { gte: now, lte: until } } }),
    prisma.flightBooking.count({ where: { client: live, direction: 'RETURN', status: { not: 'CANCELLED' }, departureAt: { gte: now, lte: until } } }),
    prisma.client.count({ where: followUpWhere }),
    prisma.task.count({ where: { status: 'OPEN', dueDate: { lt: now } } }),
    prisma.client.findMany({ where: live, orderBy: { registeredAt: 'desc' }, take: 8, include: { residenceCountry: true } }),
    prisma.appointment.findMany({
      where: { client: live, startAt: { gte: now, lte: until }, status: { notIn: ['CANCELLED', 'NO_SHOW', 'COMPLETED'] } },
      include: { client: clientSel, doctor: true, location: true }, orderBy: { startAt: 'asc' }, take: 10,
    }),
    prisma.flightBooking.findMany({
      where: { client: live, direction: 'OUTBOUND', status: { not: 'CANCELLED' }, arrivalAt: { gte: now, lte: until } },
      include: { client: clientSel }, orderBy: { arrivalAt: 'asc' }, take: 10,
    }),
    prisma.flightBooking.findMany({
      where: { client: live, direction: 'RETURN', status: { not: 'CANCELLED' }, departureAt: { gte: now, lte: until } },
      include: { client: clientSel }, orderBy: { departureAt: 'asc' }, take: 10,
    }),
    computePendingActions(),
  ]);

  res.json({
    windowDays: upcomingWindowDays,
    stats: {
      totalClients, newEnquiries, upcomingAppointments, confirmedAppointments, pendingConfirmations,
      confirmedFlights, flightsAwaitingConfirmation: flightsAwaiting, clientsAwaitingAccommodation: awaitingAccommodation,
      upcomingArrivals, upcomingDepartures, clientsRequiringFollowUp: followUps, overdueTasks,
    },
    recentClients,
    upcomingAppointments: nextAppointments,
    upcomingArrivals: arrivals,
    upcomingDepartures: departures,
    pendingActions: pending.filter((p) => p.type !== 'upcoming_appointment').slice(0, 12),
    pendingActionsTotal: pending.filter((p) => p.type !== 'upcoming_appointment').length,
  });
}));

/** Where enquiries come from and how many become patients (converted = has a non-cancelled appointment or is active/completed). */
dashboardRouter.get('/sources', requirePermission('clients:read'), ah(async (req, res) => {
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 365 * 86_400_000);
  const to = req.query.to ? new Date(String(req.query.to)) : new Date();
  const clients = await prisma.client.findMany({
    where: { registeredAt: { gte: from, lte: to }, anonymisedAt: null },
    select: { source: true, status: true, appointments: { where: { status: { notIn: ['CANCELLED', 'NO_SHOW'] } }, select: { id: true }, take: 1 } },
  });
  const map = new Map<string, { source: string; total: number; converted: number; cancelled: number }>();
  for (const c of clients) {
    const key = c.source?.trim() || '—';
    const row = map.get(key) ?? { source: key, total: 0, converted: 0, cancelled: 0 };
    row.total++;
    if (c.status === 'CANCELLED') row.cancelled++;
    else if (c.appointments.length || c.status === 'ACTIVE' || c.status === 'COMPLETED') row.converted++;
    map.set(key, row);
  }
  const rows = [...map.values()].sort((a, b) => b.total - a.total);
  const total = rows.reduce((s, r) => s + r.total, 0);
  const converted = rows.reduce((s, r) => s + r.converted, 0);
  res.json({ from, to, total, converted, rate: total ? Math.round((converted / total) * 100) : 0, rows });
}));
