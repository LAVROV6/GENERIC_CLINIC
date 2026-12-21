import { CLINIC_TIMEZONE } from './enums.js';

/** Minutes east of UTC for a time zone at a given instant (e.g. +120 for Cyprus in winter). */
export function tzOffsetMinutes(at: Date, timeZone = CLINIC_TIMEZONE): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT';
  const m = p.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/** Converts a wall-clock time in the clinic zone ("2026-12-03", 9, 30) to a UTC Date. */
export function clinicTimeToUtc(dateStr: string, hour = 0, minute = 0, timeZone = CLINIC_TIMEZONE): Date {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d, hour, minute);
  const first = guess - tzOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess - tzOffsetMinutes(new Date(first), timeZone) * 60_000);
}

/** [start, end) of a calendar day in the clinic time zone. */
export function clinicDayRange(dateStr: string, timeZone = CLINIC_TIMEZONE): { start: Date; end: Date } {
  const start = clinicTimeToUtc(dateStr, 0, 0, timeZone);
  const [y, mo, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
  return { start, end: clinicTimeToUtc(next, 0, 0, timeZone) };
}

/** "YYYY-MM-DD" of an instant in the clinic time zone. */
export function clinicDate(at: Date, timeZone = CLINIC_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Hour (0-23) of an instant in the clinic time zone. */
export function clinicHour(at: Date, timeZone = CLINIC_TIMEZONE): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(at)) % 24;
}
