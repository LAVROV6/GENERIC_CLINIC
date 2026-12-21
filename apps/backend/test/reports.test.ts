import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it, beforeAll } from 'vitest';
import { agentFor, inDays, makeClient, type TestAgent } from './helpers';
import { prisma } from '../src/db';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (e: Error | null, b: any) => void) => {
  const chunks: Buffer[] = []; res.on('data', (d: Buffer) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks)));
};
let hasPdftotext = false;
try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); hasPdftotext = true; } catch { /* optional tool */ }
const pdfText = (buf: Buffer) => {
  const f = path.join(os.tmpdir(), `t-${Date.now()}-${Math.random()}.pdf`);
  fs.writeFileSync(f, buf);
  return execFileSync('pdftotext', ['-layout', f, '-']).toString();
};
/** Number of entries in a ZIP, read from its End Of Central Directory record. */
const zipEntries = (buf: Buffer) => buf.readUInt16LE(buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 10);

let a: TestAgent;
let client: { id: string; reference: string; lastName: string };

beforeAll(async () => {
  a = await agentFor(['coordinator']);
  const fr = await prisma.country.findUniqueOrThrow({ where: { iso2: 'FR' } });
  client = await makeClient(a, { firstName: 'Nadia', lastName: `Report${Date.now()}`, residenceCountryId: fr.id, phone: '+33612345611', adminNotes: 'INTERNAL-ONLY-NOTE' });
  const appt = await a.post('/api/appointments').send({ clientId: client.id, appointmentType: 'Consultation', startAt: inDays(12, 9) });
  await a.post(`/api/appointments/${appt.body.id}/status`).send({ status: 'CONFIRMED' });
  await a.post(`/api/clients/${client.id}/flights`).send({ airline: 'Air France', flightNumber: 'AF1838', departureAirport: 'CDG', arrivalAirport: 'LCA', departureAt: inDays(11, 7), arrivalAt: inDays(11, 12), status: 'CONFIRMED', bookingReference: 'ABC123' });
  await a.post(`/api/clients/${client.id}/accommodation`).send({ name: 'Golden Bay Hotel', checkIn: '2027-01-10', checkOut: '2027-01-15', status: 'CONFIRMED' });
});

describe('PDF reports', () => {
  it('generates an itinerary PDF with client data and without internal notes', async () => {
    const res = await a.get(`/api/reports/clients/${client.id}/pdf?language=fr&template=itinerary`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const buf = res.body as Buffer;
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    if (hasPdftotext) {
      const text = pdfText(buf);
      expect(text).toContain(client.reference);
      expect(text).toContain('AF1838');
      expect(text).toContain('Golden Bay Hotel');
      expect(text).toContain('Itinéraire de voyage');
      expect(text).toMatch(/Page 1 sur \d/);
      expect(text).not.toContain('INTERNAL-ONLY-NOTE');
    }
  });

  it('internal report contains admin notes', async () => {
    const res = await a.get(`/api/reports/clients/${client.id}/pdf?language=en&template=internal`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    if (hasPdftotext) expect(pdfText(res.body)).toContain('INTERNAL-ONLY-NOTE');
  });

  it('renders Arabic PDFs with Arabic text', async () => {
    const res = await a.get(`/api/reports/clients/${client.id}/pdf?language=ar&template=itinerary`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    if (hasPdftotext) {
      const text = pdfText(res.body);
      expect(text).toContain('المواعيد'); // 'Appointments' heading (no lam-alef ligature, which pdftotext decomposes)
      expect(text).toContain(client.reference);
    }
  });

  it('bulk-exports selected clients as a ZIP of PDFs', async () => {
    const c2 = await makeClient(a);
    const res = await a.post('/api/reports/pdf/bulk').send({ clientIds: [client.id, c2.id], language: 'en', template: 'appointments' }).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(zipEntries(res.body)).toBe(2);
    const log = await prisma.auditLog.findFirst({ where: { action: 'export_pdf_bulk', userId: a.user.id } });
    expect(log).not.toBeNull();
  });
});

describe('Excel export & import', () => {
  it('exports a workbook with all 8 worksheets and the selected clients', async () => {
    const res = await a.post('/api/reports/excel').send({ clientIds: [client.id], language: 'en' }).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['All Clients', 'Appointments', 'Treatments', 'Flight Bookings', 'Accommodation', 'Airport Transfers', 'Pending Actions', 'Summary Statistics']);
    const clients = wb.getWorksheet('All Clients')!;
    expect(clients.rowCount).toBe(2);
    expect(clients.getRow(2).getCell(1).value).toBe(client.reference);
    expect(clients.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(wb.getWorksheet('Flight Bookings')!.getRow(2).getCell(5).value).toBe('AF1838');
  });

  it('filters by scope (pending confirmations only)', async () => {
    const c = await makeClient(a);
    await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Pending one', startAt: inDays(30) });
    const res = await a.post('/api/reports/excel').send({ clientIds: [client.id, c.id], scope: 'pending_confirmations', language: 'en' }).buffer(true).parse(binary);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const appts = wb.getWorksheet('Appointments')!;
    expect(appts.rowCount).toBe(2);
    expect(appts.getRow(2).getCell(5).value).toBe('Pending one');
  });

  it('imports a register with preview, validation, duplicate detection and explicit confirmation', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    const u = Date.now();
    ws.addRow(['Prénom', 'Nom', 'Date de naissance', 'Pays de résidence', 'Langue', 'E-mail', 'Téléphone']);
    ws.addRow(['Yasmine', `Import${u}`, '12/03/1991', 'Maroc', 'Arabe', `yasmine${u}@mail.test`, '0612345678']);
    ws.addRow(['', `NoFirst${u}`, '', '', '', 'bad-email', '']); // invalid
    ws.addRow(['Nadia', client.lastName, '', 'France', 'Français', '', '']); // duplicate of existing client (name)
    const file = Buffer.from(await wb.xlsx.writeBuffer());

    const preview = await a.post('/api/imports/preview').attach('file', file, 'register.xlsx');
    expect(preview.status).toBe(200);
    expect(preview.body.mapping).toMatchObject({ firstName: 'Prénom', lastName: 'Nom', email: 'E-mail', phone: 'Téléphone', residenceCountry: 'Pays de résidence' });
    expect(preview.body.summary).toMatchObject({ total: 3, valid: 2, invalid: 1, possibleDuplicates: 1 });
    const [r0, r1, r2] = preview.body.rows;
    expect(r0.data.phone).toBe('+212612345678'); // national number completed with the country code
    expect(r0.data.preferredLanguage).toBe('ar');
    expect(r1.errors.map((e: { field: string }) => e.field)).toEqual(expect.arrayContaining(['firstName', 'email']));
    expect(r2.duplicates[0].id).toBe(client.id);

    const before = await prisma.client.findUniqueOrThrow({ where: { id: client.id } });
    const commit = await a.post(`/api/imports/${preview.body.jobId}/commit`).send({ rows: [0, 1, 2] });
    expect(commit.status).toBe(200);
    expect(commit.body.created).toBe(1);
    expect(commit.body.skipped).toEqual(expect.arrayContaining([{ index: 1, reason: 'invalid' }, { index: 2, reason: 'duplicate' }]));
    const after = await prisma.client.findUniqueOrThrow({ where: { id: client.id } });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime()); // existing record untouched
    expect(await prisma.client.count({ where: { lastName: `Import${u}` } })).toBe(1);
    // A committed import cannot be committed twice
    expect((await a.post(`/api/imports/${preview.body.jobId}/commit`).send({ rows: [0] })).status).toBe(404);
  });

  it('rejects non-Excel uploads', async () => {
    const res = await a.post('/api/imports/preview').attach('file', Buffer.from('a,b'), 'x.xlsx');
    expect(res.status).toBe(400);
  });
});
