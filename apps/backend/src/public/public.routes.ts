import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { enquiryWebhookSchema, normalizeName, normalizePhoneDigits, toE164, type EnquiryWebhook } from '@ivf/shared';
import { ah, HttpError } from '../common/errors';
import { audit } from '../common/audit';
import { config } from '../config';
import { prisma, Prisma } from '../db';
import { findDuplicates, nextReference, normalizedColumns } from '../clients/clients.service';
import { verifyWebhookSignature } from '../notifications/whatsapp';

export const publicRouter = Router();
publicRouter.use(rateLimit({ windowMs: 60_000, limit: config.NODE_ENV === 'test' ? 10_000 : 60, standardHeaders: 'draft-7', legacyHeaders: false }));

// ───────────────────────── Website enquiries ─────────────────────────
const FIELD_NAMES: Record<keyof EnquiryWebhook, string[]> = {
  firstName: ['first name', 'firstname', 'prenom', 'prénom', 'ad', 'الاسم الأول'],
  lastName: ['last name', 'lastname', 'surname', 'nom', 'soyad', 'اسم العائلة'],
  fullName: ['name', 'full name', 'your name', 'nom complet', 'ad soyad', 'الاسم'],
  email: ['email', 'e-mail', 'email address', 'e-posta', 'البريد الإلكتروني'],
  phone: ['phone', 'phone number', 'whatsapp', 'mobile', 'telephone', 'téléphone', 'telefon', 'الهاتف'],
  country: ['country', 'country of residence', 'pays', 'ülke', 'البلد'],
  language: ['language', 'preferred language', 'langue', 'dil', 'اللغة'],
  treatment: ['treatment', 'treatment of interest', 'service', 'traitement', 'tedavi', 'العلاج'],
  message: ['message', 'your message', 'comments', 'notes', 'mesaj', 'الرسالة'],
  source: ['source'],
};
const keyOf = (s: string) => normalizeName(s).replace(/[?:*]/g, '').trim();

/**
 * Accepts either a flat JSON object ({ firstName, email, … }) or a Fillout-style webhook
 * ({ submission: { submissionId, questions: [{ name, value }] } }). Unknown fields are kept in the message.
 */
function parseEnquiry(body: Record<string, unknown>): { data: EnquiryWebhook; externalId: string | null; extra: string[] } {
  const extra: string[] = [];
  const sub = (body.submission ?? body) as { submissionId?: string; questions?: { name?: string; value?: unknown }[] };
  if (Array.isArray(sub.questions)) {
    const out: Record<string, string> = {};
    for (const q of sub.questions) {
      if (!q?.name || q.value == null || q.value === '') continue;
      const value = Array.isArray(q.value) ? q.value.join(', ') : typeof q.value === 'object' ? JSON.stringify(q.value) : String(q.value);
      const field = (Object.keys(FIELD_NAMES) as (keyof EnquiryWebhook)[]).find((f) => FIELD_NAMES[f].map(keyOf).includes(keyOf(q.name!)));
      if (field && !out[field]) out[field] = value; else extra.push(`${q.name}: ${value}`);
    }
    return { data: enquiryWebhookSchema.parse(out), externalId: sub.submissionId ? `form:${sub.submissionId}` : null, extra };
  }
  const id = typeof body.submissionId === 'string' ? `form:${body.submissionId}` : null;
  return { data: enquiryWebhookSchema.parse(body), externalId: id, extra };
}

const LANG: Record<string, 'fr' | 'ar' | 'en' | 'tr'> = { fr: 'fr', french: 'fr', francais: 'fr', ar: 'ar', arabic: 'ar', arabe: 'ar', 'العربية': 'ar', en: 'en', english: 'en', anglais: 'en', tr: 'tr', turkish: 'tr', turkce: 'tr', turc: 'tr' };

function checkSecret(req: Request) {
  if (!config.ENQUIRY_WEBHOOK_SECRET) throw new HttpError(404, 'not_found');
  const given = String(req.get('x-webhook-secret') ?? req.query.secret ?? '');
  const a = Buffer.from(given);
  const b = Buffer.from(config.ENQUIRY_WEBHOOK_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'invalid_secret');
}

publicRouter.post('/enquiries', ah(async (req, res) => {
  checkSecret(req);
  const { data, externalId, extra } = parseEnquiry(req.body ?? {});
  if (externalId && (await prisma.communicationLog.findUnique({ where: { externalId } }))) return res.json({ ok: true, duplicate: 'already_received' });
  let firstName = data.firstName ?? '';
  let lastName = data.lastName ?? '';
  if ((!firstName || !lastName) && data.fullName) {
    const parts = data.fullName.trim().split(/\s+/);
    firstName ||= parts[0];
    lastName ||= parts.slice(1).join(' ') || '—';
  }
  if (!firstName && !data.email && !data.phone) throw new HttpError(422, 'validation_error');
  firstName ||= '—'; lastName ||= '—';
  const countries = data.country ? await prisma.country.findMany({ select: { id: true, iso2: true, nameFr: true, nameEn: true, nameAr: true } }) : [];
  const country = countries.find((c) => [c.iso2, c.nameFr, c.nameEn, c.nameAr].some((n) => keyOf(n) === keyOf(data.country!)));
  const phone = data.phone ? toE164(data.phone.replace(/^00/, '+')) ?? (normalizePhoneDigits(data.phone) ? `+${normalizePhoneDigits(data.phone)}` : null) : null;
  const email = data.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) ? data.email.toLowerCase() : null;
  const preferredLanguage = (data.language && LANG[keyOf(data.language)]) || 'en';
  const message = [data.treatment && `Treatment: ${data.treatment}`, data.message, ...extra].filter(Boolean).join('\n') || 'Website enquiry';
  const source = data.source || 'Website form';

  const result = await prisma.$transaction(async (tx) => {
    const dups = await findDuplicates({ firstName, lastName, email, phone, whatsapp: phone }, undefined, tx);
    const strong = dups.find((d) => d.reasons.includes('email') || d.reasons.includes('phone'));
    let clientId: string;
    let created = false;
    if (strong) {
      // Existing client wrote again: never create a second record, just flag the follow-up.
      clientId = strong.id;
      await tx.client.update({ where: { id: clientId }, data: { needsFollowUp: true } });
    } else {
      const reference = await nextReference(tx);
      const c = await tx.client.create({
        data: {
          reference, firstName, lastName, email, phone, whatsapp: phone, preferredLanguage, source, status: 'ENQUIRY', journeyStage: 'NEW_ENQUIRY',
          residenceCountryId: country?.id ?? null, needsFollowUp: true, ...normalizedColumns({ firstName, lastName, email, phone }),
          adminNotes: dups.length ? `Possible duplicate of ${dups.map((d) => d.reference).join(', ')} (same name)` : null,
        },
      });
      await tx.clientJourneyEvent.create({ data: { clientId: c.id, toStage: 'NEW_ENQUIRY', note: source } });
      clientId = c.id; created = true;
    }
    await tx.communicationLog.create({
      data: {
        clientId, channel: 'OTHER', language: preferredLanguage, category: 'ENQUIRY', summary: message.slice(0, 5000), inbound: true,
        followUpRequired: true, nextFollowUpAt: new Date(Date.now() + 24 * 3600_000), externalId,
      },
    });
    await audit(null, { action: created ? 'website_enquiry_created' : 'website_enquiry_existing_client', entity: 'client', entityId: clientId, clientId, details: { source } }, tx);
    return { clientId, created };
  });
  res.status(result.created ? 201 : 200).json({ ok: true, created: result.created });
}));

// ───────────────────────── WhatsApp webhook (Meta) ─────────────────────────
/** Subscription check from Meta's dashboard. */
publicRouter.get('/whatsapp/webhook', (req, res) => {
  if (config.WHATSAPP_VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(String(req.query['hub.challenge'] ?? ''));
  }
  res.status(403).end();
});

interface WaChange { value?: { messages?: { id: string; from: string; type: string; text?: { body?: string } }[] } }
/**
 * Incoming messages. Logged into the client's history only when WHATSAPP_LOG_INBOUND=true
 * (the clinic's own business number, i.e. messages patients chose to send to the clinic).
 */
publicRouter.post('/whatsapp/webhook', ah(async (req, res) => {
  if (!verifyWebhookSignature((req as Request & { rawBody?: Buffer }).rawBody, req.get('x-hub-signature-256'))) return res.status(401).end();
  res.status(200).end(); // acknowledge quickly; Meta retries otherwise
  if (!config.WHATSAPP_LOG_INBOUND) return;
  const changes: WaChange[] = (req.body?.entry ?? []).flatMap((e: { changes?: WaChange[] }) => e.changes ?? []);
  for (const m of changes.flatMap((c) => c.value?.messages ?? [])) {
    const digits = normalizePhoneDigits(m.from);
    if (!digits) continue;
    const client = await prisma.client.findFirst({ where: { phoneNorm: digits, archivedAt: null }, select: { id: true, preferredLanguage: true } });
    if (!client) continue; // unknown numbers are not stored
    try {
      await prisma.communicationLog.create({
        data: {
          clientId: client.id, channel: 'WHATSAPP', language: client.preferredLanguage, category: 'OTHER', inbound: true, externalId: m.id,
          summary: m.type === 'text' ? (m.text?.body ?? '').slice(0, 5000) || '(message)' : `(${m.type})`,
          followUpRequired: true, nextFollowUpAt: new Date(),
        },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) console.error('[whatsapp webhook]', e);
    }
  }
}));
