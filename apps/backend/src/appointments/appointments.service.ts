import { BLOCKING_APPOINTMENT_STATUSES } from '@ivf/shared';
import { conflict } from '../common/errors';
import type { Tx } from '../db';

interface Slot {
  doctorId?: string | null;
  locationId?: string | null;
  startAt: Date;
  endAt: Date;
  excludeId?: string;
}

/**
 * Prevents double-booking a doctor or an exclusive room/resource.
 * Advisory locks serialise concurrent bookings for the same doctor/room inside the transaction.
 */
export async function assertNoConflict(tx: Tx, s: Slot) {
  if (s.doctorId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'doctor:' + s.doctorId}))`;
  let exclusiveLocation = false;
  if (s.locationId) {
    const loc = await tx.clinicLocation.findUnique({ where: { id: s.locationId }, select: { isExclusive: true } });
    exclusiveLocation = !!loc?.isExclusive;
    if (exclusiveLocation) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'location:' + s.locationId}))`;
  }
  const or = [] as object[];
  if (s.doctorId) or.push({ doctorId: s.doctorId });
  if (exclusiveLocation) or.push({ locationId: s.locationId });
  if (!or.length) return;
  const clashes = await tx.appointment.findMany({
    where: {
      OR: or,
      status: { in: BLOCKING_APPOINTMENT_STATUSES },
      startAt: { lt: s.endAt },
      endAt: { gt: s.startAt },
      ...(s.excludeId ? { NOT: { id: s.excludeId } } : {}),
    },
    select: {
      id: true, startAt: true, endAt: true, doctorId: true, locationId: true,
      client: { select: { reference: true } },
    },
  });
  if (clashes.length) {
    throw conflict(
      'appointment_conflict',
      clashes.map((c) => ({
        id: c.id, startAt: c.startAt, endAt: c.endAt, clientReference: c.client.reference,
        resource: c.doctorId && c.doctorId === s.doctorId ? 'doctor' : 'location',
      })),
    );
  }
}

export const endOf = (start: Date, minutes: number) => new Date(start.getTime() + minutes * 60_000);
