import { cleanupScans } from '../scans/scans.service';
import { clinicDate, clinicDayRange, clinicHour, reminderSettingsSchema, type Language, type ReminderSettings } from '@ivf/shared';
import { config } from '../config';
import { prisma, Prisma } from '../db';
import { getSetting } from '../settings/settings.service';
import { fillTemplate, findTemplate, templateVariables } from '../communications/templates.service';
import { computePendingActions } from '../tasks/pending.service';
import { fmt } from '../reports/pdf.service';
import { emailConfigured, sendEmail } from './mailer';
import { sendWhatsAppTemplate, sendWhatsAppText, whatsappConfigured } from './whatsapp';

export const DEFAULT_REMINDERS: ReminderSettings = {
  digestHour: 7,
  flightReminderHours: 48,
  flightReminderTemplateKey: 'flight_reminder',
  whatsappTemplateName: '',
};
export async function getReminderSettings(): Promise<ReminderSettings> {
  const parsed = reminderSettingsSchema.safeParse(await getSetting('reminders', DEFAULT_REMINDERS));
  return parsed.success ? parsed.data : DEFAULT_REMINDERS;
}

/**
 * Claims a notification slot. The unique dedupe key makes every reminder at-most-once,
 * even with several app instances or overlapping runs.
 */
async function claim(dedupeKey: string, channel: string, clientId?: string) {
  try {
    return await prisma.notificationLog.create({ data: { dedupeKey, channel, status: 'sending', clientId: clientId ?? null } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null;
    throw e;
  }
}
const finish = (id: string, status: string, recipient?: string | null, error?: string) =>
  prisma.notificationLog.update({ where: { id }, data: { status, recipient: recipient ?? null, error: error?.slice(0, 500) ?? null } });

// ─────────────────────────── Coordinator daily digest ───────────────────────────
const D: Record<Language, Record<string, string>> = {
  fr: { subject: 'Votre journée — {{date}}', appts: 'Rendez-vous aujourd’hui', arrivals: 'Arrivées aujourd’hui', transfers: 'Transferts aujourd’hui', overdue: 'Vos tâches en retard', urgent: 'Actions urgentes', none: 'Rien', open: 'Ouvrir l’application' },
  en: { subject: 'Your day — {{date}}', appts: 'Appointments today', arrivals: 'Arrivals today', transfers: 'Transfers today', overdue: 'Your overdue tasks', urgent: 'Urgent actions', none: 'None', open: 'Open the app' },
  ar: { subject: 'يومك — {{date}}', appts: 'مواعيد اليوم', arrivals: 'الوصول اليوم', transfers: 'عمليات النقل اليوم', overdue: 'مهامك المتأخرة', urgent: 'إجراءات عاجلة', none: 'لا يوجد', open: 'فتح التطبيق' },
  tr: { subject: 'Gününüz — {{date}}', appts: 'Bugünkü randevular', arrivals: 'Bugünkü varışlar', transfers: 'Bugünkü transferler', overdue: 'Geciken görevleriniz', urgent: 'Acil işlemler', none: 'Yok', open: 'Uygulamayı aç' },
};

export async function runDailyDigest(now = new Date()) {
  const settings = await getReminderSettings();
  if (clinicHour(now) < settings.digestHour) return { sent: 0, skipped: 0 };
  const today = clinicDate(now);
  const { start, end } = clinicDayRange(today);
  const users = await prisma.user.findMany({ where: { isActive: true, notificationPreference: { dailyDigest: true } }, include: { notificationPreference: true } });
  if (!users.length) return { sent: 0, skipped: 0 };
  const live = { archivedAt: null };
  const [appts, arrivals, transfers, pending] = await Promise.all([
    prisma.appointment.findMany({ where: { client: live, startAt: { gte: start, lt: end }, status: { notIn: ['CANCELLED', 'NO_SHOW'] } }, include: { client: { select: { reference: true, firstName: true, lastName: true } }, doctor: true }, orderBy: { startAt: 'asc' } }),
    prisma.flightBooking.findMany({ where: { client: live, direction: 'OUTBOUND', status: { not: 'CANCELLED' }, arrivalAt: { gte: start, lt: end } }, include: { client: { select: { reference: true, firstName: true, lastName: true } } }, orderBy: { arrivalAt: 'asc' } }),
    prisma.airportTransfer.findMany({ where: { client: live, status: { not: 'CANCELLED' }, pickupAt: { gte: start, lt: end } }, include: { client: { select: { reference: true, firstName: true, lastName: true } } }, orderBy: { pickupAt: 'asc' } }),
    computePendingActions(),
  ]);
  let sent = 0, skipped = 0;
  for (const u of users) {
    const slot = await claim(`digest:${u.id}:${today}`, 'email');
    if (!slot) continue;
    if (!emailConfigured()) { await finish(slot.id, 'skipped', u.email, 'email_not_configured'); skipped++; continue; }
    const lang = u.interfaceLanguage as Language;
    const t = D[lang];
    const f = fmt(lang);
    const name = (c: { firstName: string; lastName: string; reference: string }) => `${c.firstName} ${c.lastName} (${c.reference})`;
    const overdue = u.notificationPreference?.overdueTaskAlerts
      ? await prisma.task.findMany({ where: { assignedToId: u.id, status: 'OPEN', dueDate: { lt: now } }, orderBy: { dueDate: 'asc' }, take: 20 })
      : [];
    const sections: [string, string[]][] = [
      [t.appts, appts.map((a) => `${f.time(a.startAt)} — ${name(a.client)} — ${a.appointmentType}${a.doctor ? ` (${a.doctor.name})` : ''}`)],
      ...(u.notificationPreference?.upcomingArrivals ? [[t.arrivals, arrivals.map((a) => `${f.time(a.arrivalAt)} — ${name(a.client)} — ${[a.flightNumber, a.arrivalAirport].filter(Boolean).join(' ')}`)] as [string, string[]]] : []),
      [t.transfers, transfers.map((x) => `${f.time(x.pickupAt)} — ${name(x.client)} — ${x.pickupLocation ?? '?'} → ${x.destination ?? '?'}`)],
      ...(overdue.length ? [[t.overdue, overdue.map((x) => `${f.d(x.dueDate)} — ${x.title}`)] as [string, string[]]] : []),
      [t.urgent, pending.filter((p) => p.severity === 'high' && p.type !== 'upcoming_appointment').slice(0, 25).map((p) => `${p.client.firstName} ${p.client.lastName} (${p.client.reference}) — ${p.type.replace(/_/g, ' ')}`)],
    ];
    const text = sections.map(([h, lines]) => `${h}\n${lines.length ? lines.map((l) => `• ${l}`).join('\n') : `• ${t.none}`}`).join('\n\n') + (config.APP_URL ? `\n\n${t.open}: ${config.APP_URL}` : '');
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const html = `<div dir="${lang === 'ar' ? 'rtl' : 'ltr'}" style="font-family:Arial,sans-serif;color:#1f2933">${sections
      .map(([h, lines]) => `<h3 style="color:#0e2a33;margin:16px 0 6px">${esc(h)}</h3><ul style="margin:0;padding-inline-start:18px">${(lines.length ? lines : [t.none]).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`)
      .join('')}${config.APP_URL ? `<p><a href="${esc(config.APP_URL)}">${esc(t.open)}</a></p>` : ''}</div>`;
    try {
      await sendEmail(u.email, t.subject.replace('{{date}}', f.d(now)), text, html);
      await finish(slot.id, 'sent', u.email);
      sent++;
    } catch (e) {
      await finish(slot.id, 'failed', u.email, (e as Error).message);
    }
  }
  return { sent, skipped };
}

// ─────────────────────────── Patient flight reminders ───────────────────────────
const WA_LANG: Record<Language, string> = { fr: 'fr', en: 'en', ar: 'ar', tr: 'tr' };

/**
 * Reminds patients before their outbound flight. Sent only to clients who agreed to automatic
 * messages; otherwise (or if no channel works) a task is created for the coordinator instead.
 */
export async function runFlightReminders(now = new Date()) {
  const settings = await getReminderSettings();
  const until = new Date(now.getTime() + settings.flightReminderHours * 3600_000);
  const flights = await prisma.flightBooking.findMany({
    where: {
      direction: 'OUTBOUND', status: { in: ['BOOKED', 'CONFIRMED', 'CHANGED'] }, departureAt: { gt: now, lte: until },
      client: { archivedAt: null, anonymisedAt: null, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
    },
    include: { client: true },
  });
  const result = { whatsapp: 0, email: 0, tasks: 0 };
  for (const fl of flights) {
    const c = fl.client;
    const slot = await claim(`flight-reminder:${fl.id}:${fl.departureAt!.toISOString()}`, 'auto', c.id);
    if (!slot) continue;
    const lang = c.preferredLanguage as Language;
    const makeTask = async (why: string) => {
      await prisma.task.createMany({
        data: [{ clientId: c.id, title: `Rappel de vol à envoyer (${fl.flightNumber ?? '—'}) — ${why}`, priority: 'HIGH', dueDate: now, sourceKey: `flight-reminder:${fl.id}`, assignedToId: c.assignedCoordinatorId }],
        skipDuplicates: true,
      });
      result.tasks++;
      await finish(slot.id, 'task_created', null, why);
    };
    if (!c.consentAutoMessages) { await makeTask('pas de consentement aux messages automatiques'); continue; }
    const tpl = await findTemplate(settings.flightReminderTemplateKey, lang);
    if (!tpl) { await makeTask('modèle de message introuvable'); continue; }
    const { vars } = await templateVariables(c.id, tpl.language);
    const body = fillTemplate(tpl.body, vars);
    const subject = tpl.subject ? fillTemplate(tpl.subject, vars) : 'Reminder';
    const phone = c.whatsapp ?? c.phone;
    const errors: string[] = [];
    let channel: 'WHATSAPP' | 'EMAIL' | null = null;
    let externalId: string | null = null;
    if (whatsappConfigured() && phone) {
      try {
        externalId = settings.whatsappTemplateName
          ? await sendWhatsAppTemplate(phone, settings.whatsappTemplateName, WA_LANG[lang], [c.firstName, vars.flightNumber || '—', vars.departureDate])
          : await sendWhatsAppText(phone, body);
        channel = 'WHATSAPP';
      } catch (e) { errors.push(`whatsapp: ${(e as Error).message}`); }
    }
    if (!channel && emailConfigured() && c.email) {
      try { externalId = `email:${await sendEmail(c.email, subject, body)}`; channel = 'EMAIL'; } catch (e) { errors.push(`email: ${(e as Error).message}`); }
    }
    if (!channel) { await makeTask(errors.length ? 'échec de l’envoi automatique' : 'aucun canal configuré'); continue; }
    await prisma.communicationLog.create({
      data: { clientId: c.id, channel, language: tpl.language, category: 'TRAVEL', summary: `[Rappel automatique] ${body}`, externalId },
    });
    await finish(slot.id, 'sent', channel === 'WHATSAPP' ? phone : c.email);
    result[channel === 'WHATSAPP' ? 'whatsapp' : 'email']++;
  }
  return result;
}

export async function runJobs(now = new Date()) {
  const [digest, flights, scans] = await Promise.all([runDailyDigest(now), runFlightReminders(now), cleanupScans(now)]);
  return { digest, flights, scans };
}

let timer: NodeJS.Timeout | null = null;
let running = false;
/** Runs the jobs every 5 minutes (first run 30 s after start). */
export function startScheduler() {
  if (timer || !config.SCHEDULER_ENABLED || config.NODE_ENV === 'test') return;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runJobs(); } catch (e) { console.error('[scheduler]', e); } finally { running = false; }
  };
  setTimeout(tick, 30_000).unref();
  timer = setInterval(tick, 5 * 60_000);
  timer.unref();
}
