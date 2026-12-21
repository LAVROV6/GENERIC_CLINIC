import { describe, expect, it } from 'vitest';
import { agentFor, inDays, makeClient } from './helpers';

describe('role-based access control', () => {
  it('viewer can read but cannot write or export', async () => {
    const coord = await agentFor(['coordinator']);
    const viewer = await agentFor(['viewer']);
    const c = await makeClient(coord);
    expect((await viewer.get(`/api/clients/${c.id}`)).status).toBe(200);
    expect((await viewer.post('/api/clients').send({ firstName: 'A', lastName: 'B' })).status).toBe(403);
    expect((await viewer.patch(`/api/clients/${c.id}`).send({ city: 'X' })).status).toBe(403);
    expect((await viewer.get(`/api/reports/clients/${c.id}/pdf`)).status).toBe(403);
    expect((await viewer.post('/api/reports/excel').send({})).status).toBe(403);
  });

  it('coordinator cannot manage users, settings or read the audit log', async () => {
    const coord = await agentFor(['coordinator']);
    expect((await coord.get('/api/users')).status).toBe(403);
    expect((await coord.post('/api/users').send({})).status).toBe(403);
    expect((await coord.get('/api/audit')).status).toBe(403);
    expect((await coord.post('/api/settings/treatment-types').send({ code: 'X1', nameFr: 'x', nameEn: 'x', nameAr: 'x' })).status).toBe(403);
  });

  it('clinical notes are isolated from coordinators and encrypted', async () => {
    const coord = await agentFor(['coordinator']);
    const clinical = await agentFor(['clinical']);
    const c = await makeClient(coord);
    expect((await coord.get(`/api/clients/${c.id}/clinical-notes`)).status).toBe(403);
    expect((await clinical.post(`/api/clients/${c.id}/clinical-notes`).send({ body: 'AMH low' })).status).toBe(201);
    const notes = await clinical.get(`/api/clients/${c.id}/clinical-notes`);
    expect(notes.body[0].body).toBe('AMH low');
    expect(notes.body[0].bodyEncrypted).toBeUndefined();
    const profile = await coord.get(`/api/clients/${c.id}`);
    expect(JSON.stringify(profile.body)).not.toContain('AMH low');
  });

  it('admin manages treatment categories and users', async () => {
    const admin = await agentFor(['admin']);
    const code = `T${Date.now()}`.slice(0, 12).toUpperCase();
    const t = await admin.post('/api/settings/treatment-types').send({ code, nameFr: 'Test', nameEn: 'Test', nameAr: 'اختبار' });
    expect(t.status).toBe(201);
    const off = await admin.patch(`/api/settings/treatment-types/${t.body.id}`).send({ isActive: false });
    expect(off.body.isActive).toBe(false);
    const active = await admin.get('/api/settings/treatment-types?active=true');
    expect(active.body.find((x: { id: string }) => x.id === t.body.id)).toBeUndefined();

    const weak = await admin.post('/api/users').send({ email: `w${Date.now()}@t.local`, name: 'W', password: 'short', roles: ['coordinator'] });
    expect(weak.status).toBe(422);
    const u = await admin.post('/api/users').send({ email: `new${Date.now()}@t.local`, name: 'New Coord', password: 'StrongPassword1', roles: ['coordinator'] });
    expect(u.status).toBe(201);
    expect(u.body.passwordHash).toBeUndefined();
    expect((await admin.patch(`/api/users/${admin.user.id}`).send({ isActive: false })).status).toBe(400);
  });
});

describe('pending actions, readiness and tasks', () => {
  it('derives pending actions that resolve once data is updated', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a, { accommodationRequired: true, transferRequired: true });
    const appt = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: inDays(5) });
    const types = async () => (await a.get(`/api/tasks/pending-actions?clientId=${c.id}`)).body.map((p: { type: string }) => p.type);

    let t = await types();
    expect(t).toEqual(expect.arrayContaining(['appointment_not_confirmed', 'flight_not_booked', 'hotel_not_confirmed', 'documents_missing']));
    const high = (await a.get(`/api/tasks/pending-actions?clientId=${c.id}`)).body.find((p: { type: string }) => p.type === 'appointment_not_confirmed');
    expect(high.severity).toBe('high');

    await a.post(`/api/appointments/${appt.body.id}/status`).send({ status: 'CONFIRMED' });
    const f = await a.post(`/api/clients/${c.id}/flights`).send({ flightNumber: 'AF1', status: 'BOOKED', departureAt: inDays(4), arrivalAt: inDays(4, 14) });
    t = await types();
    expect(t).not.toContain('appointment_not_confirmed');
    expect(t).not.toContain('flight_not_booked');
    expect(t).toEqual(expect.arrayContaining(['flight_awaiting_confirmation', 'flight_ticket_missing', 'transfer_not_arranged']));

    await a.patch(`/api/clients/${c.id}/flights/${f.body.id}`).send({ status: 'CONFIRMED' });
    await a.post(`/api/clients/${c.id}/documents`).field('category', 'FLIGHT_TICKET').attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 't.pdf');
    await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'p.pdf');
    await a.post(`/api/clients/${c.id}/accommodation`).send({ name: 'Hotel', status: 'CONFIRMED' });
    await a.post(`/api/clients/${c.id}/transfers`).send({ type: 'ARRIVAL', status: 'CONFIRMED' });
    t = await types();
    expect(t.filter((x: string) => x !== 'upcoming_appointment')).toEqual([]);
  });

  it('computes readiness from applicable requirements only', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a, { accommodationRequired: false, transferRequired: false });
    let r = (await a.get(`/api/clients/${c.id}/readiness`)).body;
    // appointment + flight + passport = 3 applicable requirements
    expect(r.items).toHaveLength(3);
    expect(r.percentage).toBe(0);
    expect(r.level).toBe('ATTENTION');
    const appt = await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'X', startAt: inDays(9) });
    await a.post(`/api/appointments/${appt.body.id}/status`).send({ status: 'CONFIRMED' });
    await a.post(`/api/clients/${c.id}/flights`).send({ status: 'CONFIRMED' });
    r = (await a.get(`/api/clients/${c.id}/readiness`)).body;
    expect(r.percentage).toBe(67);
    expect(r.level).toBe('ALMOST_READY');
    expect(r.outstanding.map((o: { category: string }) => o.category)).toEqual(['PASSPORT']);
  });

  it('creates manual tasks and lists overdue ones', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a);
    const t = await a.post('/api/tasks').send({ clientId: c.id, title: 'Call hotel', dueDate: inDays(-2), priority: 'HIGH' });
    expect(t.status).toBe(201);
    const overdue = await a.get('/api/tasks?overdue=true');
    expect(overdue.body.map((x: { id: string }) => x.id)).toContain(t.body.id);
    const done = await a.patch(`/api/tasks/${t.body.id}`).send({ status: 'DONE', notes: 'Booked' });
    expect(done.body.completedAt).not.toBeNull();
    expect((await a.get('/api/tasks?overdue=true')).body.map((x: { id: string }) => x.id)).not.toContain(t.body.id);
  });

  it('logs communications and renders templates into WhatsApp/e-mail links', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a, { firstName: 'Leila', whatsapp: '+212612345679', email: `leila${Date.now()}@mail.test` });
    const log = await a.post(`/api/clients/${c.id}/communications`).send({ channel: 'WHATSAPP', language: 'fr', category: 'TRAVEL', summary: 'Sent hotel details', followUpRequired: true, nextFollowUpAt: inDays(1) });
    expect(log.status).toBe(201);
    const pend = (await a.get(`/api/tasks/pending-actions?clientId=${c.id}`)).body.map((p: { type: string }) => p.type);
    expect(pend).toContain('follow_up');
    const tpl = (await a.get('/api/settings/templates')).body.find((t: { key: string; language: string }) => t.key === 'welcome' && t.language === 'fr');
    const r = await a.get(`/api/communications/render?clientId=${c.id}&templateId=${tpl.id}`);
    expect(r.body.body).toContain('Leila');
    expect(r.body.body).toContain(c.reference);
    expect(r.body.whatsappUrl).toMatch(/^https:\/\/wa\.me\/212612345679\?text=/);
    expect(r.body.mailtoUrl).toMatch(/^mailto:/);
  });

  it('serves dashboard statistics', async () => {
    const a = await agentFor(['coordinator']);
    const res = await a.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.stats).toHaveProperty('pendingConfirmations');
    expect(res.body.stats).toHaveProperty('upcomingArrivals');
    expect(Array.isArray(res.body.pendingActions)).toBe(true);
  });
});
