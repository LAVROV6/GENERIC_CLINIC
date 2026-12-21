import { computeReadiness } from '@ivf/shared';
import { prisma, type Prisma } from '../db';
import { getClinicSettings, getReadinessConfig } from '../settings/settings.service';

export type PendingType =
  | 'appointment_not_confirmed'
  | 'flight_not_booked'
  | 'flight_awaiting_confirmation'
  | 'flight_ticket_missing'
  | 'hotel_not_confirmed'
  | 'transfer_not_arranged'
  | 'documents_missing'
  | 'passport_expiring'
  | 'follow_up'
  | 'upcoming_appointment';

export interface PendingAction {
  key: string;
  type: PendingType;
  severity: 'high' | 'medium' | 'low';
  clientId: string;
  client: { reference: string; firstName: string; lastName: string };
  dueAt: Date | null;
  entityId?: string;
  meta?: Record<string, unknown>;
}

const DAY = 86_400_000;
const PASSPORT_MARGIN_DAYS = 183;

/**
 * Pending actions are derived live from the data, so they disappear by themselves
 * as soon as the coordinator records the missing confirmation/booking/document.
 */
export async function computePendingActions(filter: { clientId?: string } = {}): Promise<PendingAction[]> {
  const [cfg, clinic] = await Promise.all([getReadinessConfig(), getClinicSettings()]);
  const now = Date.now();
  const window = clinic.upcomingWindowDays * DAY;
  const where: Prisma.ClientWhereInput = { archivedAt: null, status: { notIn: ['CANCELLED', 'COMPLETED'] } };
  if (filter.clientId) where.id = filter.clientId;
  const clients = await prisma.client.findMany({
    where,
    select: {
      id: true, reference: true, firstName: true, lastName: true, accommodationRequired: true, transferRequired: true,
      needsFollowUp: true, journeyStage: true,
      appointments: { select: { id: true, status: true, startAt: true, appointmentType: true } },
      flights: { select: { id: true, status: true, direction: true, departureAt: true, arrivalAt: true, ticketDocumentId: true } },
      accommodations: { select: { status: true } },
      transfers: { select: { status: true, type: true } },
      documents: { select: { category: true, status: true, archivedAt: true } },
      passport: { select: { expiryDate: true } },
      communications: { where: { followUpRequired: true, followUpDoneAt: null }, select: { id: true, nextFollowUpAt: true, summary: true } },
    },
  });

  const out: PendingAction[] = [];
  for (const c of clients) {
    const client = { reference: c.reference, firstName: c.firstName, lastName: c.lastName };
    const push = (type: PendingType, dueAt: Date | null, extra: Partial<PendingAction> = {}) => {
      const t = dueAt?.getTime();
      const severity = t !== undefined && t - now < 7 * DAY ? 'high' : t !== undefined && t - now < window ? 'medium' : 'low';
      out.push({ key: `${type}:${c.id}:${extra.entityId ?? ''}`, type, severity, clientId: c.id, client, dueAt, ...extra });
    };
    const activeAppts = c.appointments.filter((a) => !['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(a.status) && a.startAt.getTime() > now - DAY);
    const firstAppt = activeAppts.sort((a, b) => a.startAt.getTime() - b.startAt.getTime())[0];

    for (const a of activeAppts) {
      if (a.status !== 'CONFIRMED') push('appointment_not_confirmed', a.startAt, { entityId: a.id, meta: { appointmentType: a.appointmentType, status: a.status } });
      else if (a.startAt.getTime() - now < window && a.startAt.getTime() > now) push('upcoming_appointment', a.startAt, { entityId: a.id, severity: 'low', meta: { appointmentType: a.appointmentType } });
    }
    // Travel actions only make sense once an appointment is planned.
    if (firstAppt) {
      const outbound = c.flights.filter((f) => f.direction === 'OUTBOUND' && f.status !== 'CANCELLED');
      const booked = outbound.filter((f) => ['BOOKED', 'CONFIRMED', 'CHANGED'].includes(f.status));
      if (!booked.length) push('flight_not_booked', firstAppt.startAt);
      for (const f of outbound.filter((f) => ['BOOKED', 'CHANGED', 'BOOKING_PENDING'].includes(f.status))) {
        push('flight_awaiting_confirmation', f.departureAt ?? firstAppt.startAt, { entityId: f.id });
      }
      const hasTicketDoc = c.documents.some((d) => d.category === 'FLIGHT_TICKET' && !d.archivedAt);
      for (const f of c.flights.filter((f) => ['BOOKED', 'CONFIRMED', 'CHANGED'].includes(f.status))) {
        if (!f.ticketDocumentId && !hasTicketDoc) push('flight_ticket_missing', f.departureAt, { entityId: f.id });
      }
      if (c.accommodationRequired && !c.accommodations.some((a) => a.status === 'CONFIRMED')) push('hotel_not_confirmed', firstAppt.startAt);
      if (c.transferRequired && booked.length && !c.transfers.some((t) => t.type === 'ARRIVAL' && t.status === 'CONFIRMED')) {
        push('transfer_not_arranged', booked[0].arrivalAt ?? booked[0].departureAt);
      }
      const readiness = computeReadiness(
        { ...c, appointments: c.appointments, flights: c.flights, accommodations: c.accommodations, transfers: c.transfers, documents: c.documents },
        { ...cfg, requireAppointmentConfirmed: false, requireFlightConfirmed: false, requireAccommodation: false, requireTransfer: false },
      );
      const missing = readiness.outstanding.map((o) => o.category).filter(Boolean);
      if (missing.length) push('documents_missing', firstAppt.startAt, { meta: { categories: missing } });
      // Many airlines and border checks want a passport valid ≥ 6 months after the trip.
      const exp = c.passport?.expiryDate?.getTime();
      if (exp) {
        const ret = c.flights.filter((f) => f.direction === 'RETURN' && f.status !== 'CANCELLED').map((f) => (f.departureAt ?? f.arrivalAt)?.getTime() ?? 0);
        const tripEnd = Math.max(firstAppt.startAt.getTime(), ...ret);
        if (exp < tripEnd + PASSPORT_MARGIN_DAYS * DAY) {
          push('passport_expiring', firstAppt.startAt, { ...(exp < tripEnd ? { severity: 'high' as const } : {}), meta: { expiryDate: c.passport!.expiryDate } });
        }
      }
    }
    for (const f of c.communications) push('follow_up', f.nextFollowUpAt, { entityId: f.id, meta: { summary: f.summary.slice(0, 120) } });
    if (c.needsFollowUp && !c.communications.length) push('follow_up', null);
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity));
}
