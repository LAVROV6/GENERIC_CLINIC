import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseMrz, buildCountryList } from '@ivf/shared';
import { agentFor, inDays, makeClient, type TestAgent } from './helpers';
import { prisma } from '../src/db';
import { config } from '../src/config';
import { scansIdle } from '../src/scans/scans.service';
import { shutdownOcr } from '../src/scans/ocr';
import { extractFromText, matchCountry, parseDate, splitFullName } from '../src/scans/fields';
import { labResultPdf, mrzLines, passportImage, patientFormImage, scannedPdf } from './scan-fixtures';

let a: TestAgent;
let admin: TestAgent;
beforeAll(async () => {
  a = await agentFor(['coordinator']);
  admin = await agentFor(['admin']);
});
afterAll(async () => { await scansIdle(); await shutdownOcr(); });

/** Uploads a scan and waits for the background extraction. */
async function scan(agent: TestAgent, file: Buffer, name: string, kind: string, extra: Record<string, string> = {}) {
  let req = agent.post('/api/scans').field('kind', kind);
  for (const [k, v] of Object.entries(extra)) req = req.field(k, v);
  const up = await req.attach('file', file, name);
  expect(up.status).toBe(201);
  expect(up.body.status).toBe('PROCESSING');
  await scansIdle();
  const r = await agent.get(`/api/scans/${up.body.id}`);
  expect(r.status).toBe(200);
  return r.body;
}

describe('MRZ parser', () => {
  it('reads the ICAO specimen and validates every check digit', () => {
    const r = parseMrz('P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10')!;
    expect(r).toMatchObject({ valid: true, surname: 'ERIKSSON', givenNames: 'ANNA MARIA', documentNumber: 'L898902C3', dateOfBirth: '1974-08-12', sex: 'F' });
  });
  it('repairs typical OCR confusions (O/0, K for <) and flags wrong check digits', () => {
    const [l1, l2] = mrzLines({ state: 'DZA', surname: 'HADDAD', given: 'LEILA', number: 'O1234567', nationality: 'DZA', dob: '901124', sex: 'F', expiry: '310101' });
    const noisy = parseMrz(`${l1.replace(/<<<<<<<<$/, 'KKKKKKKK')}\n${l2.replace('901124', '9O1124')}`)!;
    expect(noisy.valid).toBe(true);
    expect(noisy).toMatchObject({ surname: 'HADDAD', givenNames: 'LEILA', dateOfBirth: '1990-11-24', nationalityIso2: 'DZ' });
    const tampered = parseMrz(`${l1}\n${l2.replace('901124', '901125')}`)!;
    expect(tampered.valid).toBe(false);
    expect(tampered.checks.dateOfBirth).toBe(false);
  });
});

describe('field extraction from text', () => {
  const countries = buildCountryList();
  it('reads labelled fields in French, English and Turkish', () => {
    const fr = extractFromText('Nom : BENALI\nPrénom(s) : Amina\nNé(e) le : 12/03/1988\nNationalité : Marocaine\nTél. : 06 12 34 56 78\nPays : France', 'PATIENT_FORM', countries);
    expect(fr.client).toMatchObject({
      lastName: { value: 'Benali' }, firstName: { value: 'Amina' }, dateOfBirth: { value: '1988-03-12' },
      nationality: { value: 'MA' }, residenceCountry: { value: 'FR' },
    });
    // National number without +: parsed with the client's country
    expect(fr.client.phone?.value).toBe('+33612345678');
    const tr = extractFromText('Adı Soyadı: Ayşe YILMAZ\nDoğum Tarihi: 05.04.1992\nE-posta: ayse@example.com', 'PATIENT_FORM', countries);
    expect(tr.client).toMatchObject({ firstName: { value: 'Ayşe' }, lastName: { value: 'Yilmaz' }, dateOfBirth: { value: '1992-04-05' }, email: { value: 'ayse@example.com' } });
    const en = extractFromText('Surname  SMITH     Given names  Jane\nDate of birth: March 3, 1985', 'PATIENT_FORM', countries);
    expect(en.client).toMatchObject({ lastName: { value: 'Smith' }, firstName: { value: 'Jane' }, dateOfBirth: { value: '1985-03-03' } });
  });
  it('parses dates, countries and names conservatively', () => {
    expect(parseDate('31/12/1990')?.value).toBe('1990-12-31');
    expect(parseDate('12/31/1990')).toEqual({ value: '1990-12-31', confidence: 'medium' });
    expect(parseDate('3 mars 1985')?.value).toBe('1985-03-03');
    expect(parseDate('31/02/1990')).toBeNull();
    expect(matchCountry('Algérienne', countries)?.iso2).toBe('DZ');
    expect(matchCountry('Türkiye', countries)?.iso2).toBe('TR');
    expect(splitFullName('HADDAD Leila')).toMatchObject({ firstName: 'Leila', lastName: 'Haddad' });
  });
});

describe('scan intake', () => {
  it('reads a passport photo, creates the client and files the passport details', async () => {
    const { png } = passportImage();
    const s = await scan(a, png, 'passport.png', 'PASSPORT');
    expect(s.status).toBe('READY');
    expect(s.result.mrz.valid).toBe(true);
    expect(s.result.passport).toMatchObject({
      passportNumber: { value: '18FV42731', confidence: 'high' }, expiryDate: { value: '2033-06-14' }, placeOfBirth: { value: 'LYON' }, issueDate: { value: '2023-06-15' },
    });
    expect(s.result.client).toMatchObject({ firstName: { value: 'Amina Sarah' }, lastName: { value: 'Benali' }, dateOfBirth: { value: '1988-03-12' }, gender: { value: 'FEMALE' } });

    const fr = await prisma.country.findUniqueOrThrow({ where: { iso2: 'FR' } });
    const lastName = `Benali${Date.now()}`;
    const applied = await a.post(`/api/scans/${s.id}/apply`).send({
      newClient: { firstName: 'Amina Sarah', lastName, dateOfBirth: '1988-03-12', gender: 'FEMALE', nationalityId: fr.id, preferredLanguage: 'fr' },
      passport: { documentType: 'P', passportNumber: '18FV42731', surname: 'BENALI', givenNames: 'AMINA SARAH', nationalityId: fr.id, issuingCountryId: fr.id, sex: 'F', dateOfBirth: '1988-03-12', expiryDate: '2033-06-14', issueDate: '2023-06-15', placeOfBirth: 'LYON', mrzVerified: true },
      document: { category: 'PASSPORT' },
    });
    expect(applied.status).toBe(200);
    const client = await prisma.client.findUniqueOrThrow({ where: { id: applied.body.clientId }, include: { documents: true, passport: true } });
    expect(client.lastName).toBe(lastName);
    expect(client.source).toBe('scan');
    expect(client.documents).toHaveLength(1);
    expect(client.documents[0].category).toBe('PASSPORT');
    // Encrypted at rest; readable through the API
    expect(client.passport!.passportNumberEncrypted).not.toContain('18FV42731');
    const pp = await a.get(`/api/clients/${client.id}/passport`);
    expect(pp.body).toMatchObject({ passportNumber: '18FV42731', mrzVerified: true, issuingCountry: { iso2: 'FR' }, sourceDocumentId: client.documents[0].id });
    expect(pp.body.passportNumberEncrypted).toBeUndefined();
    // The filed document is the same file; extracted text is dropped once applied
    expect((await a.get(`/api/documents/${client.documents[0].id}/download`)).status).toBe(200);
    const row = await prisma.documentScan.findUniqueOrThrow({ where: { id: s.id } });
    expect(row).toMatchObject({ status: 'APPLIED', resultEncrypted: null, documentId: client.documents[0].id });
    expect((await a.post(`/api/scans/${s.id}/apply`).send({ clientId: client.id, document: { category: 'PASSPORT' } })).status).toBe(409);
    // The audit log never holds the number
    const logs = await prisma.auditLog.findMany({ where: { clientId: client.id } });
    expect(JSON.stringify(logs)).not.toContain('18FV42731');
  });

  it('reads an upside-down photo and a scanned PDF of the passport', async () => {
    const flipped = await scan(a, passportImage({ rotate180: true }).png, 'passport-flipped.png', 'PASSPORT');
    expect(flipped.result.mrz.valid).toBe(true);
    const pdf = await scan(a, await scannedPdf(passportImage().png), 'passport.pdf', 'PASSPORT');
    expect(pdf.result.passport.passportNumber.value).toBe('18FV42731');
  });

  it('suggests an existing client and updates only the ticked fields from a patient form', async () => {
    const c = await makeClient(a, { firstName: 'Leila', lastName: 'Haddad', email: 'leila.haddad@example.com' });
    const s = await scan(a, patientFormImage(), 'form.png', 'PATIENT_FORM');
    expect(s.result.client).toMatchObject({
      dateOfBirth: { value: '1990-11-24' }, nationality: { value: 'DZ' }, residenceCountry: { value: 'FR' }, city: { value: 'Marseille' },
      phone: { value: '+33612345678' }, whatsapp: { value: '+213551234567' }, emergencyContactName: { value: 'Karim Haddad' }, emergencyContactPhone: { value: '+33698765432' },
    });
    expect(s.result.document.suggestedCategory).toBe('PATIENT_FORM');
    expect(s.matches.map((m: { id: string }) => m.id)).toContain(c.id);

    const r = await a.post(`/api/scans/${s.id}/apply`).send({
      clientId: c.id,
      clientUpdate: { dateOfBirth: '1990-11-24', city: 'Marseille', whatsapp: '+213551234567' },
      document: { category: 'PATIENT_FORM' },
    });
    expect(r.status).toBe(200);
    const after = await prisma.client.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.city).toBe('Marseille');
    expect(after.whatsapp).toBe('+213551234567');
    expect(after.phone).toBeNull(); // not ticked → untouched
  });

  it('files a medical document as a lab result without reading its values', async () => {
    const c = await makeClient(a);
    const s = await scan(a, await labResultPdf(), 'labo.pdf', 'MEDICAL', { clientId: c.id });
    expect(s.result.document).toMatchObject({ suggestedCategory: 'LAB_RESULT', date: '2026-12-02' });
    expect(s.result.passport).toBeUndefined();
    // The client chosen at upload is used when none is given
    const r = await a.post(`/api/scans/${s.id}/apply`).send({ document: { category: 'LAB_RESULT', notes: 'Bilan hormonal' } });
    expect(r.body.clientId).toBe(c.id);
    const docs = await a.get(`/api/clients/${c.id}`);
    expect(docs.body.documents.map((d: { category: string }) => d.category)).toContain('LAB_RESULT');
  });

  it('refuses a duplicate new client unless confirmed', async () => {
    const c = await makeClient(a, { firstName: 'Amina', lastName: `Dup${Date.now()}` });
    const s = await scan(a, patientFormImage(), 'form.png', 'PATIENT_FORM');
    const dup = await a.post(`/api/scans/${s.id}/apply`).send({ newClient: { firstName: 'Amina', lastName: c.lastName }, document: { category: 'PATIENT_FORM' } });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('possible_duplicate');
    expect((await prisma.documentScan.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('READY'); // nothing half-saved
    const ok = await a.post(`/api/scans/${s.id}/apply`).send({ newClient: { firstName: 'Amina', lastName: c.lastName, confirmDuplicate: true }, document: { category: 'PATIENT_FORM' } });
    expect(ok.status).toBe(200);
  });

  it('discards a scan and deletes its file', async () => {
    const up = await a.post('/api/scans').field('kind', 'PATIENT_FORM').attach('file', patientFormImage(), 'f.png');
    await scansIdle();
    const row = await prisma.documentScan.findUniqueOrThrow({ where: { id: up.body.id } });
    expect((await a.del(`/api/scans/${up.body.id}`)).status).toBe(204);
    await expect(fs.stat(path.join(config.storageDir, row.storageKey))).rejects.toThrow();
    expect((await a.get(`/api/scans/${up.body.id}`)).status).toBe(404);
    expect((await a.get('/api/scans')).body.find((x: { id: string }) => x.id === up.body.id)).toBeUndefined();
  });

  it('enforces permissions and confidentiality', async () => {
    const viewer = await agentFor(['viewer']);
    expect((await viewer.post('/api/scans').field('kind', 'MEDICAL').attach('file', await labResultPdf(), 'l.pdf')).status).toBe(403);
    expect((await viewer.get('/api/scans')).status).toBe(403);
    expect((await a.post('/api/scans').field('kind', 'MEDICAL').field('isConfidential', 'true').attach('file', await labResultPdf(), 'l.pdf')).status).toBe(403);
    expect((await a.post('/api/scans').field('kind', 'MEDICAL').attach('file', Buffer.from('<script>'), 'x.pdf')).status).toBe(400);

    const clinical = await agentFor(['clinical', 'coordinator']);
    const up = await clinical.post('/api/scans').field('kind', 'MEDICAL').field('isConfidential', 'true').attach('file', await labResultPdf(), 'l.pdf');
    expect(up.status).toBe(201);
    await scansIdle();
    expect((await a.get(`/api/scans/${up.body.id}`)).status).toBe(404);
    expect((await a.get('/api/scans')).body.find((x: { id: string }) => x.id === up.body.id)).toBeUndefined();
    expect((await clinical.get(`/api/scans/${up.body.id}`)).status).toBe(200);
  });

  it('uses the AI service only when an admin turns it on, and keeps valid MRZ values', async () => {
    expect((await a.put('/api/settings/system/scanning').send({ aiEnabled: true, retentionDays: 30 })).status).toBe(403);
    expect((await admin.put('/api/settings/system/scanning').send({ aiEnabled: true, retentionDays: 30 })).status).toBe(200);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      content: [{ type: 'tool_use', name: 'record_details', input: {
        client: { firstName: { value: 'AMINA-WRONG', confidence: 'high' }, city: { value: 'Lyon', confidence: 'medium' } },
        passport: { passportNumber: { value: 'XXXX', confidence: 'high' }, issuingAuthority: { value: 'Préfecture du Rhône', confidence: 'medium' } },
        documentDate: null, documentTitle: null, isLabResult: false,
      } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    try {
      const s = await scan(a, passportImage().png, 'p.png', 'PASSPORT');
      expect(fetchSpy).toHaveBeenCalledOnce();
      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://api.anthropic.com/v1/messages');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('test-anthropic-key');
      expect(s.result.engine).toBe('ai');
      expect(s.result.passport.passportNumber.value).toBe('18FV42731'); // MRZ with valid check digits wins
      expect(s.result.client.firstName.value).toBe('Amina Sarah');
      expect(s.result.client.city.value).toBe('Lyon'); // AI fills gaps
      expect(s.result.passport.issuingAuthority.value).toBe('Préfecture du Rhône');
    } finally {
      fetchSpy.mockRestore();
      await admin.put('/api/settings/system/scanning').send({ aiEnabled: false, retentionDays: 30 });
    }
  });

  it('discards unreviewed scans after the retention period', async () => {
    const up = await a.post('/api/scans').field('kind', 'PATIENT_FORM').attach('file', patientFormImage(), 'old.png');
    await scansIdle();
    await prisma.documentScan.update({ where: { id: up.body.id }, data: { createdAt: inDays(-40) } });
    const { cleanupScans } = await import('../src/scans/scans.service');
    expect((await cleanupScans()).discarded).toBeGreaterThanOrEqual(1);
    expect((await prisma.documentScan.findUniqueOrThrow({ where: { id: up.body.id } })).status).toBe('DISCARDED');
  });
});

describe('passport details', () => {
  it('validates, saves and flags a passport that expires too soon for the trip', async () => {
    const c = await makeClient(a);
    expect((await a.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'AB 12' })).status).toBe(422);
    expect((await a.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'AB1234567', issueDate: '2030-01-01', expiryDate: '2029-01-01' })).body.error).toBe('passport_dates_invalid');
    const soon = inDays(60).toISOString().slice(0, 10);
    const saved = await a.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'ab1234567', expiryDate: soon });
    expect(saved.status).toBe(200);
    expect(saved.body.passportNumber).toBe('AB1234567');
    await a.post('/api/appointments').send({ clientId: c.id, appointmentType: 'Consultation', startAt: inDays(10) });
    const pend = (await a.get(`/api/tasks/pending-actions?clientId=${c.id}`)).body.find((p: { type: string }) => p.type === 'passport_expiring');
    expect(pend).toBeDefined();
    await a.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'AB1234567', expiryDate: inDays(900).toISOString().slice(0, 10) });
    const after = (await a.get(`/api/tasks/pending-actions?clientId=${c.id}`)).body.map((p: { type: string }) => p.type);
    expect(after).not.toContain('passport_expiring');
    const viewer = await agentFor(['viewer']);
    expect((await viewer.get(`/api/clients/${c.id}/passport`)).status).toBe(200);
    expect((await viewer.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'AB1234567' })).status).toBe(403);
  });

  it('is exported and erased with the client (GDPR)', async () => {
    const c = await makeClient(a);
    await a.put(`/api/clients/${c.id}/passport`).send({ passportNumber: 'ZZ9876543' });
    const pending = await a.post('/api/scans').field('kind', 'PASSPORT').field('clientId', c.id).attach('file', patientFormImage(), 'p.png');
    await scansIdle();
    const binary = (res: NodeJS.ReadableStream & { setEncoding: (e: string) => void }, cb: (e: Error | null, b: Buffer) => void) => {
      const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => chunks.push(d));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    const zip = await admin.get(`/api/gdpr/clients/${c.id}/export`).buffer(true).parse(binary as never);
    expect(zip.status).toBe(200);
    const row = await prisma.documentScan.findUniqueOrThrow({ where: { id: pending.body.id } });
    expect((await admin.post(`/api/gdpr/clients/${c.id}/anonymise`).send({ confirmReference: c.reference })).status).toBe(200);
    expect(await prisma.clientPassport.findUnique({ where: { clientId: c.id } })).toBeNull();
    expect(await prisma.documentScan.findUnique({ where: { id: row.id } })).toBeNull();
    await expect(fs.stat(path.join(config.storageDir, row.storageKey))).rejects.toThrow();
  });
});
