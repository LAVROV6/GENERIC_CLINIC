import { describe, expect, it, beforeAll } from 'vitest';
import { agentFor, inDays, makeClient, type TestAgent } from './helpers';
import { prisma } from '../src/db';

let a: TestAgent;
let doctorId: string;
let roomId: string;
let sharedLocId: string;

beforeAll(async () => {
  a = await agentFor(['coordinator']);
  doctorId = (await prisma.doctor.create({ data: { name: `Dr Test ${Date.now()}` } })).id;
  roomId = (await prisma.clinicLocation.create({ data: { name: `Transfer room ${Date.now()}`, isExclusive: true } })).id;
  sharedLocId = (await prisma.clinicLocation.create({ data: { name: `Waiting area ${Date.now()}`, isExclusive: false } })).id;
});

describe('appointments', () => {
  it('creates appointments as REQUESTED — never auto-confirmed', async () => {
    const c = await makeClient(a);
    const res = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: inDays(30), durationMinutes: 30, status: 'CONFIRMED' });
    // CONFIRMED is not an allowed initial status
    expect(res.status).toBe(422);
    const ok = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: inDays(30), durationMinutes: 30 });
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe('REQUESTED');
    expect(ok.body.confirmedAt).toBeNull();
  });

  it('prevents overlapping bookings for the same doctor', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const start = inDays(40, 10);
    const first = await a.post('/api/appointments').send({ clientId: c1.id, appointmentType: 'Scan', doctorId, startAt: start, durationMinutes: 60 });
    expect(first.status).toBe(201);
    const overlap = await a.post('/api/appointments').send({ clientId: c2.id, appointmentType: 'Scan', doctorId, startAt: new Date(start.getTime() + 30 * 60_000), durationMinutes: 30 });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error).toBe('appointment_conflict');
    // Back-to-back is fine
    const after = await a.post('/api/appointments').send({ clientId: c2.id, appointmentType: 'Scan', doctorId, startAt: new Date(start.getTime() + 60 * 60_000), durationMinutes: 30 });
    expect(after.status).toBe(201);
  });

  it('serialises concurrent bookings for the same slot (only one wins)', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const start = inDays(45, 8);
    const results = await Promise.all([c1, c2].map((c) => a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Scan', doctorId, startAt: start, durationMinutes: 30 })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('prevents overlaps in exclusive rooms only', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const start = inDays(50, 11);
    expect((await a.post('/api/appointments').send({ clientId: c1.id, appointmentType: 'Transfer', locationId: roomId, startAt: start })).status).toBe(201);
    expect((await a.post('/api/appointments').send({ clientId: c2.id, appointmentType: 'Transfer', locationId: roomId, startAt: start })).status).toBe(409);
    expect((await a.post('/api/appointments').send({ clientId: c1.id, appointmentType: 'Wait', locationId: sharedLocId, startAt: start })).status).toBe(201);
    expect((await a.post('/api/appointments').send({ clientId: c2.id, appointmentType: 'Wait', locationId: sharedLocId, startAt: start })).status).toBe(201);
  });

  it('frees the slot when cancelled and blocks re-activation into a conflict', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const start = inDays(55, 9);
    const first = await a.post('/api/appointments').send({ clientId: c1.id, appointmentType: 'Scan', doctorId, startAt: start });
    const cancel = await a.post(`/api/appointments/${first.body.id}/status`).send({ status: 'CANCELLED', note: 'Client request' });
    expect(cancel.body.status).toBe('CANCELLED');
    expect(cancel.body.cancellationReason).toBe('Client request');
    expect((await a.post('/api/appointments').send({ clientId: c2.id, appointmentType: 'Scan', doctorId, startAt: start })).status).toBe(201);
    const reactivate = await a.post(`/api/appointments/${first.body.id}/status`).send({ status: 'REQUESTED' });
    expect(reactivate.status).toBe(409);
  });

  it('reschedules (requiring re-confirmation), checks conflicts and keeps history', async () => {
    const c = await makeClient(a);
    const other = await makeClient(a);
    const busy = inDays(60, 14);
    await a.post('/api/appointments').send({ clientId: other.id, appointmentType: 'Scan', doctorId, startAt: busy });
    const appt = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Scan', doctorId, startAt: inDays(60, 9) });
    await a.post(`/api/appointments/${appt.body.id}/status`).send({ status: 'CONFIRMED' });
    expect((await a.post(`/api/appointments/${appt.body.id}/reschedule`).send({ startAt: busy })).status).toBe(409);
    const moved = await a.post(`/api/appointments/${appt.body.id}/reschedule`).send({ startAt: inDays(61, 9), note: 'Doctor unavailable' });
    expect(moved.status).toBe(200);
    expect(moved.body.status).toBe('RESCHEDULED');
    expect(moved.body.confirmedAt).toBeNull();
    const detail = await a.get(`/api/appointments/${appt.body.id}`);
    expect(detail.body.history.map((h: { action: string }) => h.action)).toEqual(['rescheduled', 'status_changed', 'created']);
  });

  it('confirming sets confirmedAt and advances the client journey', async () => {
    const c = await makeClient(a);
    const appt = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: inDays(70) });
    const conf = await a.post(`/api/appointments/${appt.body.id}/status`).send({ status: 'CONFIRMED' });
    expect(conf.body.confirmedAt).not.toBeNull();
    const client = await prisma.client.findUniqueOrThrow({ where: { id: c.id } });
    expect(client.journeyStage).toBe('APPOINTMENT_CONFIRMED');
  });

  it('lists appointments in a date range for the calendar', async () => {
    const c = await makeClient(a);
    await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Calendar check', startAt: inDays(80, 12) });
    const res = await a.get(`/api/appointments?from=${inDays(80, 0).toISOString()}&to=${inDays(81, 0).toISOString()}`);
    expect(res.body.some((x: { clientId: string }) => x.clientId === c.id)).toBe(true);
  });
});
