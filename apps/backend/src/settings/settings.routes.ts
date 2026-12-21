import { Router } from 'express';
import {
  clinicSettingsSchema, doctorSchema, locationSchema, pathwayChecklistsSchema, readinessConfigSchema, templateSchema, treatmentTypeSchema,
} from '@ivf/shared';
import { getChecklists } from '../clients/checklists.service';
import { securitySettingsSchema } from '@ivf/shared';
import { clearSecurityCache, getSecuritySettings } from './settings.service';
import { reminderSettingsSchema, scanSettingsSchema } from '@ivf/shared';
import { aiConfigured, getScanSettings } from '../scans/ai';
import { config } from '../config';
import { emailConfigured, sendEmail } from '../notifications/mailer';
import { whatsappConfigured } from '../notifications/whatsapp';
import { getReminderSettings, runJobs } from '../notifications/jobs';
import { HttpError } from '../common/errors';
import { z } from 'zod';
import { ah } from '../common/errors';
import { audit } from '../common/audit';
import { prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { getClinicSettings, getReadinessConfig, setSetting } from './settings.service';

export const settingsRouter = Router();
const admin = requirePermission('settings:manage');

settingsRouter.get('/countries', ah(async (_req, res) => {
  res.json(await prisma.country.findMany({ orderBy: { nameEn: 'asc' } }));
}));

settingsRouter.get('/system', ah(async (_req, res) => {
  res.json({ clinic: await getClinicSettings(), readiness: await getReadinessConfig() });
}));
settingsRouter.put('/system/clinic', admin, ah(async (req, res) => {
  const v = clinicSettingsSchema.parse(req.body);
  await setSetting('clinic', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'clinic' });
  res.json(v);
}));
settingsRouter.put('/system/readiness', admin, ah(async (req, res) => {
  const v = readinessConfigSchema.parse(req.body);
  await setSetting('readiness', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'readiness' });
  res.json(v);
}));

settingsRouter.get('/system/security', ah(async (_req, res) => { res.json(await getSecuritySettings()); }));
settingsRouter.put('/system/security', admin, ah(async (req, res) => {
  const v = securitySettingsSchema.parse(req.body);
  // Prevent self-lockout: the administrator must use 2FA before requiring it for everyone.
  if (v.requireMfa) {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { mfaEnabledAt: true } });
    if (!me.mfaEnabledAt) throw new HttpError(400, 'enable_mfa_first');
  }
  await setSetting('security', v);
  clearSecurityCache();
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'security', details: v });
  res.json(v);
}));
// ── Integrations & reminders ──
settingsRouter.get('/integrations', ah(async (_req, res) => {
  res.json({
    email: emailConfigured(),
    whatsapp: whatsappConfigured(),
    whatsappInbound: whatsappConfigured() && config.WHATSAPP_LOG_INBOUND && !!config.WHATSAPP_APP_SECRET,
    enquiryWebhook: !!config.ENQUIRY_WEBHOOK_SECRET,
    scheduler: config.SCHEDULER_ENABLED,
    scanAi: aiConfigured(),
    appUrl: config.APP_URL ?? null,
  });
}));
settingsRouter.post('/integrations/test-email', admin, ah(async (req, res) => {
  if (!emailConfigured()) throw new HttpError(400, 'email_not_configured');
  // Report SMTP failures (wrong host, password…) to the admin instead of a generic 500: diagnosing them is this button's job.
  try {
    await sendEmail(req.user!.email, 'Test — IVF coordination', 'E-mail delivery works.');
  } catch (e) {
    throw new HttpError(502, 'email_send_failed', String((e as { message?: string; code?: string })?.message || (e as { code?: string })?.code || 'send failed').slice(0, 200));
  }
  res.json({ ok: true, to: req.user!.email });
}));
settingsRouter.get('/system/scanning', ah(async (_req, res) => { res.json({ ...(await getScanSettings()), aiConfigured: aiConfigured(), ocrLanguages: config.SCAN_OCR_LANGS.split('+') }); }));
settingsRouter.put('/system/scanning', admin, ah(async (req, res) => {
  const v = scanSettingsSchema.parse(req.body);
  if (v.aiEnabled && !aiConfigured()) throw new HttpError(400, 'ai_not_configured');
  await setSetting('scanning', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'scanning', details: v });
  res.json(v);
}));
settingsRouter.get('/system/reminders', ah(async (_req, res) => { res.json(await getReminderSettings()); }));
settingsRouter.put('/system/reminders', admin, ah(async (req, res) => {
  const v = reminderSettingsSchema.parse(req.body);
  await setSetting('reminders', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'reminders' });
  res.json(v);
}));
settingsRouter.post('/notifications/run', admin, ah(async (req, res) => {
  const result = await runJobs();
  await audit(req, { action: 'run_notification_jobs', entity: 'system_setting', details: result });
  res.json(result);
}));
settingsRouter.get('/notification-log', admin, ah(async (_req, res) => {
  res.json(await prisma.notificationLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }));
}));
settingsRouter.get('/system/checklists', ah(async (_req, res) => { res.json(await getChecklists()); }));
settingsRouter.put('/system/checklists', admin, ah(async (req, res) => {
  const v = pathwayChecklistsSchema.parse(req.body);
  await setSetting('pathwayChecklists', v);
  await audit(req, { action: 'update', entity: 'system_setting', entityId: 'pathwayChecklists' });
  res.json(v);
}));

/** Generic CRUD for small reference tables managed by administrators. */
function referenceCrud<S extends z.ZodTypeAny>(
  path: string,
  entity: string,
  model: { findMany: Function; create: Function; update: Function },
  schema: S,
  orderBy: object,
  readPermissionFree = true,
) {
  settingsRouter.get(`/${path}`, ah(async (req, res) => {
    const activeOnly = req.query.active === 'true';
    res.json(await model.findMany({ where: activeOnly ? { isActive: true } : {}, orderBy }));
  }));
  settingsRouter.post(`/${path}`, admin, ah(async (req, res) => {
    const row = await model.create({ data: schema.parse(req.body) });
    await audit(req, { action: 'create', entity, entityId: row.id });
    res.status(201).json(row);
  }));
  settingsRouter.patch(`/${path}/:id`, admin, ah(async (req, res) => {
    const data = (schema as unknown as z.AnyZodObject).partial().parse(req.body);
    const row = await model.update({ where: { id: req.params.id }, data });
    await audit(req, { action: 'update', entity, entityId: row.id, details: { fields: Object.keys(data) } });
    res.json(row);
  }));
  void readPermissionFree;
}

referenceCrud('treatment-types', 'treatment_type', prisma.treatmentType, treatmentTypeSchema, [{ sortOrder: 'asc' }, { nameEn: 'asc' }]);
referenceCrud('doctors', 'doctor', prisma.doctor, doctorSchema, { name: 'asc' });
referenceCrud('locations', 'clinic_location', prisma.clinicLocation, locationSchema, { name: 'asc' });
referenceCrud('templates', 'message_template', prisma.messageTemplate, templateSchema, [{ key: 'asc' }, { language: 'asc' }]);

settingsRouter.get('/notifications', ah(async (req, res) => {
  const pref = await prisma.notificationPreference.upsert({ where: { userId: req.user!.id }, create: { userId: req.user!.id }, update: {} });
  res.json(pref);
}));
settingsRouter.put('/notifications', ah(async (req, res) => {
  const data = z.object({ overdueTaskAlerts: z.boolean(), upcomingArrivals: z.boolean(), dailyDigest: z.boolean() }).partial().parse(req.body);
  res.json(await prisma.notificationPreference.upsert({ where: { userId: req.user!.id }, create: { userId: req.user!.id, ...data }, update: data }));
}));
