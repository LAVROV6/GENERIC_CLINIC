import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, beforeAll } from 'vitest';
import { agentFor, inDays, makeClient, type TestAgent } from './helpers';
import { prisma } from '../src/db';

let a: TestAgent;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c80000000049454e44ae426082', 'hex');

beforeAll(async () => { a = await agentFor(['coordinator']); });

describe('flights, accommodation and transfers', () => {
  it('records a flight and stamps confirmation date when confirmed', async () => {
    const c = await makeClient(a);
    const f = await a.post(`/api/clients/${c.id}/flights`).send({ airline: 'Air France', flightNumber: 'AF1234', departureAirport: 'CDG', arrivalAirport: 'LCA', departureAt: inDays(20, 8), arrivalAt: inDays(20, 13), status: 'BOOKED' });
    expect(f.status).toBe(201);
    expect(f.body.confirmedAt).toBeNull();
    const conf = await a.patch(`/api/clients/${c.id}/flights/${f.body.id}`).send({ status: 'CONFIRMED' });
    expect(conf.body.confirmedAt).not.toBeNull();
    const changed = await a.patch(`/api/clients/${c.id}/flights/${f.body.id}`).send({ status: 'CHANGED' });
    expect(changed.body.confirmedAt).toBeNull();
  });

  it('never exposes or modifies a record through another client URL', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const f = await a.post(`/api/clients/${c1.id}/flights`).send({ flightNumber: 'TK1', status: 'BOOKED' });
    expect((await a.patch(`/api/clients/${c2.id}/flights/${f.body.id}`).send({ status: 'CANCELLED' })).status).toBe(404);
    expect((await a.del(`/api/clients/${c2.id}/flights/${f.body.id}`)).status).toBe(404);
    const list = await a.get(`/api/clients/${c2.id}/flights`);
    expect(list.body).toHaveLength(0);
    const still = await prisma.flightBooking.findUniqueOrThrow({ where: { id: f.body.id } });
    expect(still.status).toBe('BOOKED');
  });

  it('refuses to link another client’s document as a ticket', async () => {
    const c1 = await makeClient(a);
    const c2 = await makeClient(a);
    const doc = await a.post(`/api/clients/${c1.id}/documents`).field('category', 'FLIGHT_TICKET').attach('file', PDF, 'ticket.pdf');
    const f = await a.post(`/api/clients/${c2.id}/flights`).send({ flightNumber: 'X1', ticketDocumentId: doc.body.id });
    expect(f.status).toBe(404);
  });

  it('manages accommodation and transfers', async () => {
    const c = await makeClient(a);
    const acc = await a.post(`/api/clients/${c.id}/accommodation`).send({ name: 'Hotel Larnaca', checkIn: '2027-01-10', checkOut: '2027-01-20', status: 'CONFIRMED' });
    expect(acc.status).toBe(201);
    const tr = await a.post(`/api/clients/${c.id}/transfers`).send({ type: 'ARRIVAL', pickupAt: inDays(20, 14), pickupLocation: 'LCA airport', destination: 'Hotel Larnaca', provider: 'Cyprus Cabs' });
    expect(tr.status).toBe(201);
    expect(tr.body.status).toBe('PENDING');
    const profile = await a.get(`/api/clients/${c.id}`);
    expect(profile.body.accommodations).toHaveLength(1);
    expect(profile.body.transfers).toHaveLength(1);
  });
});

describe('documents', () => {
  it('uploads, encrypts at rest and downloads the identical file', async () => {
    const c = await makeClient(a);
    const up = await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', PNG, 'passport.png');
    expect(up.status).toBe(201);
    expect(up.body.mimeType).toBe('image/png');
    const row = await prisma.document.findUniqueOrThrow({ where: { id: up.body.id } });
    const onDisk = await fs.readFile(path.join(process.env.STORAGE_DIR!, row.storageKey));
    expect(onDisk.includes(PNG.subarray(0, 8))).toBe(false); // encrypted
    const dl = await a.get(`/api/documents/${up.body.id}/download`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = []; res.on('data', (d: Buffer) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    expect(dl.headers['content-disposition']).toMatch(/attachment/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects files whose content does not match an allowed type', async () => {
    const c = await makeClient(a);
    const fake = await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', Buffer.from('<script>alert(1)</script>'), 'evil.pdf');
    expect(fake.status).toBe(400);
    expect(fake.body.error).toBe('unsupported_file_type');
    const wrongExt = await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', PDF, 'file.exe');
    expect(wrongExt.status).toBe(400);
  });

  it('replaces a document and keeps the old one archived', async () => {
    const c = await makeClient(a);
    const v1 = await a.post(`/api/clients/${c.id}/documents`).field('category', 'PASSPORT').attach('file', PDF, 'v1.pdf');
    const v2 = await a.post(`/api/documents/${v1.body.id}/replace`).attach('file', PNG, 'v2.png');
    expect(v2.status).toBe(201);
    expect(v2.body.replacesId).toBe(v1.body.id);
    const old = await prisma.document.findUniqueOrThrow({ where: { id: v1.body.id } });
    expect(old.status).toBe('REPLACED');
    expect(old.archivedAt).not.toBeNull();
    const profile = await a.get(`/api/clients/${c.id}`);
    expect(profile.body.documents.map((d: { id: string }) => d.id)).toEqual([v2.body.id]);
  });

  it('hides confidential documents from coordinators', async () => {
    const admin = await agentFor(['admin']);
    const c = await makeClient(admin);
    const conf = await admin.post(`/api/clients/${c.id}/documents`).field('category', 'CONSENT').field('isConfidential', 'true').attach('file', PDF, 'consent.pdf');
    expect(conf.status).toBe(201);
    expect((await a.get(`/api/documents/${conf.body.id}/download`)).status).toBe(404);
    const profile = await a.get(`/api/clients/${c.id}`);
    expect(profile.body.documents).toHaveLength(0);
    // Coordinators cannot upload confidential documents either
    const denied = await a.post(`/api/clients/${c.id}/documents`).field('category', 'CONSENT').field('isConfidential', 'true').attach('file', PDF, 'x.pdf');
    expect(denied.status).toBe(403);
  });
});
