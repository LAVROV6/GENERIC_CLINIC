import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ah } from '../common/errors';
import { audit } from '../common/audit';
import { prisma } from '../db';
import { requireAuth } from '../auth/middleware';

export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** RFC 5545 line folding (75 octets). */
const fold = (line: string) => {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
};

interface Ev { uid: string; start: Date; end: Date; summary: string; location?: string | null; description?: string }

export function toIcs(name: string, events: Ev[]) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IVF Client Coordination//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'X-PUBLISHED-TTL:PT30M',
  ];
  const now = stamp(new Date());
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${now}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`, `SUMMARY:${esc(e.summary)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * Personal, read-only calendar feed (Google Calendar, Apple Calendar, Outlook "subscribe by URL").
 * Calendar apps sync through their own servers, so events carry only the client reference —
 * never names, phone numbers or medical details.
 */
export const calendarPublicRouter = Router();
calendarPublicRouter.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false }));
calendarPublicRouter.get('/:token.ics', ah(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { calendarTokenHash: hashToken(req.params.token) },
    include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
  });
  const perms = new Set(user?.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key)));
  if (!user || !user.isActive || !perms.has('appointments:read')) return res.status(404).end();
  const from = new Date(Date.now() - 30 * 86_400_000);
  const to = new Date(Date.now() + 180 * 86_400_000);
  const live = { archivedAt: null };
  const [appts, transfers] = await Promise.all([
    prisma.appointment.findMany({
      where: { client: live, startAt: { gte: from, lte: to }, status: { notIn: ['CANCELLED', 'NO_SHOW'] } },
      include: { client: { select: { reference: true } }, doctor: { select: { name: true } }, location: { select: { name: true } } },
    }),
    perms.has('travel:read')
      ? prisma.airportTransfer.findMany({
          where: { client: live, pickupAt: { gte: from, lte: to }, status: { not: 'CANCELLED' } },
          include: { client: { select: { reference: true } } },
        })
      : Promise.resolve([]),
  ]);
  const events: Ev[] = [
    ...appts.map((a) => ({
      uid: `appt-${a.id}@ivf-coordination`, start: a.startAt, end: a.endAt,
      summary: `${a.client.reference} · ${a.appointmentType}${a.status === 'CONFIRMED' ? '' : ' (?)'}`,
      location: a.location?.name, description: [a.doctor?.name, a.status].filter(Boolean).join(' · '),
    })),
    ...transfers.filter((t) => t.pickupAt).map((t) => ({
      uid: `transfer-${t.id}@ivf-coordination`, start: t.pickupAt!, end: new Date(t.pickupAt!.getTime() + 60 * 60_000),
      summary: `🚗 ${t.client.reference} · ${t.type === 'DEPARTURE' ? '→ airport' : 'airport →'}`,
      location: t.pickupLocation, description: [t.destination, t.provider].filter(Boolean).join(' · '),
    })),
  ];
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.send(toIcs('IVF coordination', events));
}));

/** Create / rotate / revoke the current user's feed URL. The token is shown once; only its hash is stored. */
export const calendarTokenRouter = Router();
calendarTokenRouter.post('/', requireAuth, ah(async (req, res) => {
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.user.update({ where: { id: req.user!.id }, data: { calendarTokenHash: hashToken(token) } });
  await audit(req, { action: 'calendar_token_created', entity: 'user', entityId: req.user!.id });
  res.json({ path: `/api/calendar/${token}.ics` });
}));
calendarTokenRouter.delete('/', requireAuth, ah(async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { calendarTokenHash: null } });
  await audit(req, { action: 'calendar_token_revoked', entity: 'user', entityId: req.user!.id });
  res.status(204).end();
}));
