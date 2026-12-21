import crypto from 'node:crypto';
import request from 'supertest';
import nodemailer from 'nodemailer';
import { beforeAll, describe, expect, it } from 'vitest';
import { clinicDate, clinicTimeToUtc } from '@ivf/shared';
import { agentFor, app, createUser, inDays, makeClient, PASSWORD, type TestAgent } from './helpers';
import { prisma } from '../src/db';
import { totp } from '../src/auth/totp';
import { setWhatsAppFetch } from '../src/notifications/whatsapp';
import { setTransport } from '../src/notifications/mailer';
import { runDailyDigest, runFlightReminders } from '../src/notifications/jobs';
import { clearSecurityCache } from '../src/settings/settings.service';

const binary = (res: any, cb: (e: Error | null, b: any) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const chunks: Buffer[] = []; res.on('data', (d: Buffer) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const H = { 'X-Requested-With': 'ivf-app' };
const sentWhatsApp: { to: string; body: unknown }[] = [];
const sentMail: { to: string; subject: string }[] = [];

let a: TestAgent;
beforeAll(async () => {
  a = await agentFor(['coordinator']);
  setWhatsAppFetch((async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sentWhatsApp.push({ to: body.to, body });
    return new Response(JSON.stringify({ messages: [{ id: `wamid.${crypto.randomUUID()}` }] }), { status: 200 });
  }) as unknown as typeof fetch);
  const t = nodemailer.createTransport({ jsonTransport: true });
  const orig = t.sendMail.bind(t);
  t.sendMail = ((m: { to: string; subject: string }) => { sentMail.push({ to: m.to, subject: m.subject }); return orig(m); }) as typeof t.sendMail;
  setTransport(t);
});

describe('driver sheet', () => {
  it('lists the day’s transfers and flags arrivals without a transfer', async () => {
    const day = clinicDate(inDays(3));
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    await a.post(`/api/clients/${c1.id}/flights`).send({ flightNumber: 'TK968', arrivalAirport: 'ECN', arrivalAt: clinicTimeToUtc(day, 10, 15), status: 'CONFIRMED' });
    await a.post(`/api/clients/${c1.id}/transfers`).send({ type: 'ARRIVAL', pickupAt: clinicTimeToUtc(day, 10, 30), pickupLocation: 'Ercan (ECN)', destination: 'Hotel Salamis', provider: 'Ahmet', status: 'CONFIRMED' });
    await a.post(`/api/clients/${c2.id}/flights`).send({ flightNumber: 'PC1950', arrivalAirport: 'LCA', arrivalAt: clinicTimeToUtc(day, 22, 0), status: 'BOOKED' });
    const res = await a.get(`/api/travel/driver-sheet?date=${day}&language=fr`);
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r: { clientId: string }) => r.clientId)).toContain(c1.id);
    expect(res.body.rows.find((r: { clientId: string }) => r.clientId === c1.id).flight).toContain('TK968');
    expect(res.body.missing.map((r: { clientId: string }) => r.clientId)).toContain(c2.id);
    expect(res.body.text).toContain('TK968');
    const pdf = await a.get(`/api/travel/driver-sheet.pdf?date=${day}&language=ar`).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('pathway checklists', () => {
  it('creates the pathway tasks once, and dates them from the first appointment', async () => {
    const c = await makeClient(a, { treatmentPathway: 'IMMERSIVE' });
    let tasks = await prisma.task.findMany({ where: { clientId: c.id } });
    expect(tasks).toHaveLength(6);
    expect(tasks.every((t) => t.sourceKey?.startsWith('IMMERSIVE:') && t.dueDate === null)).toBe(true);
    const start = inDays(40);
    await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: start });
    tasks = await prisma.task.findMany({ where: { clientId: c.id, sourceKey: 'IMMERSIVE:hotel' } });
    expect(tasks[0].dueDate?.getTime()).toBe(start.getTime() - 21 * 86_400_000);
    expect((await a.post(`/api/clients/${c.id}/checklist`)).body.created).toBe(0); // idempotent
    await a.patch(`/api/clients/${c.id}`).send({ treatmentPathway: 'COORDINATED' });
    expect(await prisma.task.count({ where: { clientId: c.id, sourceKey: { startsWith: 'COORDINATED:' } } })).toBe(6);
  });
});

describe('partners', () => {
  it('links both records, copies travel once, and unlinks both', async () => {
    const p1 = await makeClient(a);
    const p2 = await makeClient(a);
    expect((await a.post(`/api/clients/${p1.id}/partner`).send({ partnerId: p2.id })).status).toBe(200);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: p2.id } })).partnerId).toBe(p1.id);
    const profile = await a.get(`/api/clients/${p2.id}`);
    expect(profile.body.partner.id).toBe(p1.id);
    await a.post(`/api/clients/${p1.id}/flights`).send({ flightNumber: 'TK1', departureAt: inDays(10), status: 'BOOKED' });
    await a.post(`/api/clients/${p1.id}/accommodation`).send({ name: 'Hotel A', checkIn: '2027-02-01', status: 'CONFIRMED' });
    expect((await a.post(`/api/clients/${p1.id}/partner/copy-travel`).send({})).body).toEqual({ flights: 1, accommodation: 1, transfers: 0 });
    expect((await a.post(`/api/clients/${p1.id}/partner/copy-travel`).send({})).body).toEqual({ flights: 0, accommodation: 0, transfers: 0 });
    expect(await prisma.flightBooking.count({ where: { clientId: p2.id } })).toBe(1);
    expect((await a.del(`/api/clients/${p2.id}/partner`)).status).toBe(204);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: p1.id } })).partnerId).toBeNull();
    expect((await a.post(`/api/clients/${p1.id}/partner`).send({ partnerId: p1.id })).status).toBe(400);
  });
});

describe('quotes & invoices', () => {
  it('numbers, totals, converts to an invoice and renders a PDF', async () => {
    const c = await makeClient(a);
    const q = await a.post(`/api/clients/${c.id}/quotes`).send({
      language: 'tr', currency: 'EUR', discount: 100,
      items: [{ description: 'IVF package', quantity: 1, unitPrice: 3500 }, { description: 'Hotel (7 nights)', quantity: 7, unitPrice: 60.5 }],
    });
    expect(q.status).toBe(201);
    expect(q.body.number).toMatch(/^QUO-\d{4}-\d{4}$/);
    expect(Number(q.body.total)).toBe(3500 + 423.5 - 100);
    const q2 = await a.post(`/api/clients/${c.id}/quotes`).send({ items: [{ description: 'x', quantity: 1, unitPrice: 1 }] });
    expect(parseInt(q2.body.number.slice(-4), 10)).toBe(parseInt(q.body.number.slice(-4), 10) + 1);
    const inv = await a.post(`/api/clients/${c.id}/quotes/${q.body.id}/invoice`);
    expect(inv.body.number).toMatch(/^INV-/);
    expect((await prisma.quote.findUniqueOrThrow({ where: { id: q.body.id } })).status).toBe('ACCEPTED');
    const pdf = await a.get(`/api/clients/${c.id}/quotes/${inv.body.id}/pdf`).buffer(true).parse(binary);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const viewer = await agentFor(['viewer']);
    expect((await viewer.get(`/api/clients/${c.id}/quotes`)).status).toBe(200);
    expect((await viewer.post(`/api/clients/${c.id}/quotes`).send({ items: [{ description: 'x', quantity: 1, unitPrice: 1 }] })).status).toBe(403);
  });
});

describe('calendar feed', () => {
  it('serves an ICS feed with references only, and stops after revocation', async () => {
    const c = await makeClient(a, { firstName: 'Secretname' });
    await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Scan', startAt: inDays(5) });
    const { body } = await a.post('/api/auth/calendar-token');
    const ics = await request(app).get(body.path);
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.text).toContain('BEGIN:VCALENDAR');
    expect(ics.text).toContain(`${c.reference} · Scan`);
    expect(ics.text).not.toContain('Secretname');
    await a.del('/api/auth/calendar-token');
    expect((await request(app).get(body.path)).status).toBe(404);
  });
});

describe('two-factor authentication', () => {
  it('enrols, then requires a code (or a one-time recovery code) at login', async () => {
    const u = await createUser(['coordinator']);
    const agent = request.agent(app);
    await agent.post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    const setup = await agent.post('/api/auth/mfa/setup').set(H);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    expect((await agent.post('/api/auth/mfa/enable').set(H).send({ code: '000000' })).status).toBe(400);
    const enabled = await agent.post('/api/auth/mfa/enable').set(H).send({ code: totp(setup.body.secret) });
    expect(enabled.body.recoveryCodes).toHaveLength(8);

    const fresh = request.agent(app);
    const step1 = await fresh.post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    expect(step1.body.mfaRequired).toBe(true);
    expect((await fresh.get('/api/auth/me')).status).toBe(401); // no session yet
    expect((await fresh.post('/api/auth/login/mfa').set(H).send({ mfaToken: step1.body.mfaToken, code: '123456' })).status).toBe(401);
    const ok = await fresh.post('/api/auth/login/mfa').set(H).send({ mfaToken: step1.body.mfaToken, code: totp(setup.body.secret) });
    expect(ok.status).toBe(200);
    expect((await fresh.get('/api/auth/me')).body.mfaEnabled).toBe(true);

    const rc = enabled.body.recoveryCodes[0];
    const r1 = await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    expect((await request(app).post('/api/auth/login/mfa').set(H).send({ mfaToken: r1.body.mfaToken, code: rc })).status).toBe(200);
    const r2 = await request(app).post('/api/auth/login').set(H).send({ email: u.email, password: PASSWORD });
    expect((await request(app).post('/api/auth/login/mfa').set(H).send({ mfaToken: r2.body.mfaToken, code: rc })).status).toBe(401); // used up
  });

  it('blocks users without 2FA when an administrator requires it', async () => {
    const admin = await agentFor(['admin']);
    const coord = await agentFor(['coordinator']);
    // An admin without 2FA cannot switch the requirement on (would lock themselves out).
    expect((await admin.put('/api/settings/system/security').send({ requireMfa: true })).body.error).toBe('enable_mfa_first');
    const setup = await admin.post('/api/auth/mfa/setup');
    await admin.post('/api/auth/mfa/enable').send({ code: totp(setup.body.secret) });
    expect((await admin.put('/api/settings/system/security').send({ requireMfa: true })).status).toBe(200);
    clearSecurityCache();
    try {
      const res = await coord.get('/api/clients');
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('mfa_setup_required');
      expect((await coord.get('/api/auth/me')).body.mfaRequired).toBe(true);
    } finally {
      await admin.put('/api/settings/system/security').send({ requireMfa: false });
      clearSecurityCache();
    }
  });
});

describe('website enquiries', () => {
  const secret = 'test-enquiry-secret-0123456789abcdef';
  it('rejects a wrong secret', async () => {
    expect((await request(app).post('/api/public/enquiries').set('X-Webhook-Secret', 'nope').send({ email: 'x@y.z' })).status).toBe(401);
  });
  it('creates an enquiry from a flat payload and does not duplicate a known client', async () => {
    const email = `lead${Date.now()}@mail.test`;
    const r = await request(app).post('/api/public/enquiries').set('X-Webhook-Secret', secret)
      .send({ fullName: 'Salma Benali', email, phone: '+212 6 70 00 00 01', country: 'Maroc', language: 'Arabic', treatment: 'Egg donation', message: 'Hello' });
    expect(r.status).toBe(201);
    const c = await prisma.client.findFirstOrThrow({ where: { emailNorm: email }, include: { communications: true, residenceCountry: true } });
    expect(c).toMatchObject({ firstName: 'Salma', lastName: 'Benali', status: 'ENQUIRY', preferredLanguage: 'ar', source: 'Website form', needsFollowUp: true });
    expect(c.residenceCountry?.iso2).toBe('MA');
    expect(c.communications[0].summary).toContain('Egg donation');
    const again = await request(app).post('/api/public/enquiries').set('X-Webhook-Secret', secret).send({ fullName: 'Salma B.', email, message: 'Again' });
    expect(again.status).toBe(200);
    expect(await prisma.client.count({ where: { emailNorm: email } })).toBe(1);
  });
  it('understands Fillout-style payloads and ignores repeated deliveries', async () => {
    const email = `fillout${Date.now()}@mail.test`;
    const payload = { submission: { submissionId: `sub_${Date.now()}`, questions: [
      { name: 'First Name', value: 'Claire' }, { name: 'Last Name', value: 'Dubois' }, { name: 'Email', value: email },
      { name: 'Preferred language', value: 'Français' }, { name: 'How did you hear about us?', value: 'Instagram' },
    ] } };
    expect((await request(app).post('/api/public/enquiries').set('X-Webhook-Secret', secret).send(payload)).status).toBe(201);
    expect((await request(app).post('/api/public/enquiries').set('X-Webhook-Secret', secret).send(payload)).body.duplicate).toBe('already_received');
    const c = await prisma.client.findFirstOrThrow({ where: { emailNorm: email }, include: { communications: true } });
    expect(c.preferredLanguage).toBe('fr');
    expect(c.communications[0].summary).toContain('Instagram');
  });
  it('reports lead sources and conversion', async () => {
    const res = await a.get('/api/dashboard/sources');
    expect(res.body.rows.find((r: { source: string }) => r.source === 'Website form').total).toBeGreaterThanOrEqual(1);
  });
});

describe('WhatsApp Business', () => {
  it('sends through the API and logs the message', async () => {
    const c = await makeClient(a, { whatsapp: '+905338000001' });
    const r = await a.post('/api/communications/whatsapp/send').send({ clientId: c.id, body: 'Merhaba!', category: 'TRAVEL' });
    expect(r.status).toBe(201);
    expect(r.body.externalId).toMatch(/^wamid\./);
    expect(sentWhatsApp.at(-1)).toMatchObject({ to: '905338000001' });
  });
  it('verifies the webhook and logs inbound messages from known clients only', async () => {
    const c = await makeClient(a, { whatsapp: '+905338000002' });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [
      { id: `wamid.in.${Date.now()}`, from: '905338000002', type: 'text', text: { body: 'When is my transfer?' } },
      { id: `wamid.unknown.${Date.now()}`, from: '19999999999', type: 'text', text: { body: 'spam' } },
    ] } }] }] });
    const sig = 'sha256=' + crypto.createHmac('sha256', 'test-app-secret').update(body).digest('hex');
    expect((await request(app).post('/api/public/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=bad').send(body)).status).toBe(401);
    expect((await request(app).post('/api/public/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 300));
    const logs = await prisma.communicationLog.findMany({ where: { clientId: c.id, inbound: true } });
    expect(logs[0].summary).toBe('When is my transfer?');
    expect(await prisma.communicationLog.count({ where: { summary: 'spam' } })).toBe(0);
    const v = await request(app).get('/api/public/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42');
    expect(v.text).toBe('42');
  });
});

describe('automatic reminders', () => {
  it('sends flight reminders once to consenting clients and creates a task otherwise', async () => {
    const yes = await makeClient(a, { whatsapp: '+905338000003', consentAutoMessages: true, preferredLanguage: 'tr' });
    const no = await makeClient(a, { whatsapp: '+905338000004' });
    for (const c of [yes, no]) await a.post(`/api/clients/${c.id}/flights`).send({ flightNumber: 'TK968', departureAt: new Date(Date.now() + 20 * 3600_000), arrivalAt: new Date(Date.now() + 23 * 3600_000), status: 'CONFIRMED' });
    await runFlightReminders();
    await runFlightReminders(); // second run must not resend
    const logs = await prisma.communicationLog.findMany({ where: { clientId: yes.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0].summary).toContain('TK968');
    expect(logs[0].summary).toContain('Merhaba'); // Turkish template
    expect(await prisma.communicationLog.count({ where: { clientId: no.id } })).toBe(0);
    expect(await prisma.task.count({ where: { clientId: no.id, sourceKey: { startsWith: 'flight-reminder:' } } })).toBe(1);
  });
  it('e-mails the daily digest once per day to users who asked for it', async () => {
    const u = await createUser(['coordinator']);
    await prisma.notificationPreference.create({ data: { userId: u.id, dailyDigest: true } });
    const morning = clinicTimeToUtc(clinicDate(new Date()), 10, 0);
    await runDailyDigest(morning);
    await runDailyDigest(morning);
    expect(sentMail.filter((m) => m.to === u.email)).toHaveLength(1);
  });
});

describe('GDPR tools', () => {
  it('exports a client’s data and anonymises it irreversibly (admin only)', async () => {
    const admin = await agentFor(['admin']);
    const c = await makeClient(a, { firstName: 'Erase', email: `erase${Date.now()}@mail.test`, phone: '+33612340099' });
    await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'p.pdf');
    expect((await a.get(`/api/gdpr/clients/${c.id}/export`)).status).toBe(403);
    const zip = await admin.get(`/api/gdpr/clients/${c.id}/export`).buffer(true).parse(binary);
    expect(zip.status).toBe(200);
    expect((zip.body as Buffer).includes(Buffer.from('client-data.json'))).toBe(true);
    expect((await admin.post(`/api/gdpr/clients/${c.id}/anonymise`).send({ confirmReference: 'WRONG' })).body.error).toBe('reference_mismatch');
    expect((await admin.post(`/api/gdpr/clients/${c.id}/anonymise`).send({ confirmReference: c.reference })).status).toBe(200);
    const after = await prisma.client.findUniqueOrThrow({ where: { id: c.id } });
    expect(after).toMatchObject({ firstName: 'Anonymised', email: null, phone: null });
    expect(after.anonymisedAt).not.toBeNull();
    expect(await prisma.document.count({ where: { clientId: c.id } })).toBe(0);
    expect((await a.patch(`/api/clients/${c.id}`).send({ firstName: 'Back' })).status).toBe(400);
  });
});

describe('Turkish', () => {
  it('accepts Turkish as a client language and renders Turkish PDFs', async () => {
    const c = await makeClient(a, { preferredLanguage: 'tr' });
    const pdf = await a.get(`/api/reports/clients/${c.id}/pdf?language=tr&template=itinerary`).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
