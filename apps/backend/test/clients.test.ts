import { describe, expect, it } from 'vitest';
import { agentFor, makeClient } from './helpers';
import { prisma } from '../src/db';

describe('client management', () => {
  it('registers a client with a unique reference and E.164 phone', async () => {
    const a = await agentFor(['coordinator']);
    const morocco = await prisma.country.findUniqueOrThrow({ where: { iso2: 'MA' } });
    const res = await a.post('/api/clients').send({
      firstName: 'Fatima', lastName: `El Amrani ${Date.now()}`, preferredLanguage: 'ar', phone: '+212 6 61 00 00 01',
      residenceCountryId: morocco.id, nationalityId: morocco.id, dateOfBirth: '1990-05-01', treatmentPathway: 'IMMERSIVE',
    });
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^IVF-\d{4}-\d{4}$/);
    expect(res.body.phone).toBe('+212661000001');
    expect(res.body.status).toBe('ENQUIRY');
    expect(res.body.journeyStage).toBe('NEW_ENQUIRY');
    expect(res.body.treatmentPathway).toBe('IMMERSIVE');
  });

  it('supports Unicode (Arabic, accented) names and finds them by search', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a, { firstName: 'مريم', lastName: 'بن علي' + Date.now() });
    const accented = await makeClient(a, { firstName: 'Hélène', lastName: 'Dupré' + Date.now() });
    const r1 = await a.get(`/api/clients?q=${encodeURIComponent('مريم')}`);
    expect(r1.body.items.map((x: { id: string }) => x.id)).toContain(c.id);
    const r2 = await a.get('/api/clients?q=helene');
    expect(r2.body.items.map((x: { id: string }) => x.id)).toContain(accented.id);
  });

  it('rejects invalid data with validation errors', async () => {
    const a = await agentFor(['coordinator']);
    const res = await a.post('/api/clients').send({ firstName: '', lastName: 'X', email: 'not-an-email', phone: '12' });
    expect(res.status).toBe(422);
    const paths = res.body.issues.map((i: { path: string }) => i.path);
    expect(paths).toEqual(expect.arrayContaining(['firstName', 'email', 'phone']));
  });

  it('detects duplicates by e-mail, phone and name+date of birth', async () => {
    const a = await agentFor(['coordinator']);
    const unique = Date.now();
    const base = await makeClient(a, { firstName: 'Sarah', lastName: `Martin${unique}`, email: `sarah${unique}@mail.test`, phone: '+33612345600', dateOfBirth: '1985-02-03' });

    const byEmail = await a.post('/api/clients').send({ firstName: 'Other', lastName: 'Person', email: `SARAH${unique}@mail.test` });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.error).toBe('possible_duplicate');
    expect(byEmail.body.details[0].id).toBe(base.id);
    expect(byEmail.body.details[0].reasons).toContain('email');

    const byPhone = await a.post('/api/clients').send({ firstName: 'Other', lastName: 'Person2', whatsapp: '+33 6 12 34 56 00' });
    expect(byPhone.status).toBe(409);
    expect(byPhone.body.details[0].reasons).toContain('phone');

    const byName = await a.post('/api/clients').send({ firstName: 'sarah', lastName: `MARTIN${unique}`, dateOfBirth: '1985-02-03' });
    expect(byName.status).toBe(409);
    expect(byName.body.details[0].reasons).toContain('name_and_dob');

    // Different person with the same name but different DOB is not flagged
    const sameNameOtherDob = await a.post('/api/clients/check-duplicates').send({ firstName: 'Sarah', lastName: `Martin${unique}`, dateOfBirth: '1999-01-01' });
    expect(sameNameOtherDob.body).toHaveLength(0);

    // Coordinator can deliberately override
    const forced = await a.post('/api/clients').send({ firstName: 'Other', lastName: 'Person', email: `sarah${unique}@mail.test`, confirmDuplicate: true });
    expect(forced.status).toBe(201);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: forced.body.id, action: 'create' } });
    expect((audit?.details as { duplicateOverride: boolean }).duplicateOverride).toBe(true);
  });

  it('edits, archives and hides archived clients from the default list', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a);
    const upd = await a.patch(`/api/clients/${c.id}`).send({ city: 'Lyon', adminNotes: 'VIP' });
    expect(upd.status).toBe(200);
    expect(upd.body.city).toBe('Lyon');
    const auditRow = await prisma.auditLog.findFirst({ where: { entityId: c.id, action: 'update' } });
    expect((auditRow?.details as { fields: string[] }).fields).toEqual(expect.arrayContaining(['city', 'adminNotes']));

    expect((await a.post(`/api/clients/${c.id}/archive`)).status).toBe(200);
    const list = await a.get(`/api/clients?q=${c.lastName}`);
    expect(list.body.items).toHaveLength(0);
    const archived = await a.get(`/api/clients?q=${c.lastName}&archived=true`);
    expect(archived.body.items).toHaveLength(1);
  });

  it('filters by language and paginates', async () => {
    const a = await agentFor(['coordinator']);
    await makeClient(a, { preferredLanguage: 'en' });
    const res = await a.get('/api/clients?language=en&pageSize=1');
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].preferredLanguage).toBe('en');
    expect(res.body.total).toBeGreaterThanOrEqual(1);
  });

  it('lets the coordinator move journey stages freely (incl. exceptions) and records history', async () => {
    const a = await agentFor(['coordinator']);
    const c = await makeClient(a);
    const r = await a.post(`/api/clients/${c.id}/journey`).send({ stage: 'ARRIVED', note: 'Arrived early' });
    expect(r.status).toBe(200);
    expect(r.body.journeyStage).toBe('ARRIVED');
    const cancelled = await a.patch(`/api/clients/${c.id}`).send({ status: 'CANCELLED' });
    expect(cancelled.body.status).toBe('CANCELLED');
    const profile = await a.get(`/api/clients/${c.id}`);
    expect(profile.body.journeyEvents[0].toStage).toBe('ARRIVED');
  });
});
