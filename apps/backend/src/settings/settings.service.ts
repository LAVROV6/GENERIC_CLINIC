import { DEFAULT_READINESS_CONFIG, readinessConfigSchema, type ClinicSettings, type ReadinessConfig } from '@ivf/shared';
import { prisma, type Prisma } from '../db';

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  clinicName: 'Demo IVF Clinic',
  clinicAddress: null,
  clinicPhone: null,
  clinicEmail: null,
  upcomingWindowDays: 14,
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return row ? ({ ...fallback, ...(row.value as object) } as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value: value as Prisma.InputJsonValue },
    update: { value: value as Prisma.InputJsonValue },
  });
}

export const getClinicSettings = () => getSetting('clinic', DEFAULT_CLINIC_SETTINGS);
export async function getReadinessConfig(): Promise<ReadinessConfig> {
  const v = await getSetting('readiness', DEFAULT_READINESS_CONFIG);
  const parsed = readinessConfigSchema.safeParse(v);
  return parsed.success ? parsed.data : DEFAULT_READINESS_CONFIG;
}

// Short cache: checked on every request when two-factor is enforced.
let securityCache: { at: number; value: { requireMfa: boolean } } | null = null;
export async function getSecuritySettings() {
  if (securityCache && Date.now() - securityCache.at < 30_000) return securityCache.value;
  const value = await getSetting('security', { requireMfa: false });
  securityCache = { at: Date.now(), value };
  return value;
}
export const clearSecurityCache = () => { securityCache = null; };
