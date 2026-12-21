import i18n from '@/i18n';
import { CLINIC_TIMEZONE } from '@ivf/shared';

const locale = () => (i18n.language === 'fr' ? 'fr-FR' : i18n.language === 'ar' ? 'ar-u-nu-latn' : i18n.language === 'tr' ? 'tr-TR' : 'en-GB');
/** All clinic times are shown in Cyprus time. */
export const CLINIC_TZ = CLINIC_TIMEZONE;

export const fmtDateTime = (v?: string | Date | null) =>
  v ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: CLINIC_TZ }).format(new Date(v)) : '—';
export const fmtDate = (v?: string | Date | null) =>
  v ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: CLINIC_TZ }).format(new Date(v)) : '—';
/** For DATE columns stored as midnight UTC. */
export const fmtDay = (v?: string | Date | null) =>
  v ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(v)) : '—';
export const fmtTime = (v?: string | Date | null) =>
  v ? new Intl.DateTimeFormat(locale(), { timeStyle: 'short', timeZone: CLINIC_TZ }).format(new Date(v)) : '—';
export const fmtMoney = (v: unknown, cur = 'EUR') =>
  v === null || v === undefined || v === '' ? '—' : new Intl.NumberFormat(locale(), { style: 'currency', currency: cur }).format(Number(v));
export const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

/** Converts an ISO date to the value of <input type="datetime-local"> in Cyprus time. */
export function toLocalInput(v?: string | Date | null): string {
  if (!v) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: CLINIC_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(v));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}

/** Interprets a datetime-local value as Cyprus wall-clock time and returns an ISO string. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const [d, t] = v.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, day, hh, mm);
  // Find the offset of Cyprus at that moment (handles summer time).
  const offsetMin = (ts: number) => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: CLINIC_TZ, timeZoneName: 'longOffset' }).formatToParts(new Date(ts)).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT';
    const mt = p.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    return mt ? (mt[1] === '-' ? -1 : 1) * (Number(mt[2]) * 60 + Number(mt[3] ?? 0)) : 0;
  };
  const ts = guess - offsetMin(guess) * 60_000;
  return new Date(guess - offsetMin(ts) * 60_000).toISOString();
}

export const toDateInput = (v?: string | Date | null) => (v ? new Date(v).toISOString().slice(0, 10) : '');
