import { CLINIC_TIMEZONE, type Language } from '@ivf/shared';
import { prisma } from '../db';
import { notFound } from '../common/errors';
import { getClinicSettings } from '../settings/settings.service';
import { localeFor } from '../reports/labels';

/** Variables available in message templates: {{firstName}}, {{flightNumber}}, … */
export async function templateVariables(clientId: string, lang: Language) {
  const [client, clinic] = await Promise.all([
    prisma.client.findUnique({
      where: { id: clientId },
      include: {
        appointments: { where: { status: { notIn: ['CANCELLED', 'NO_SHOW'] }, startAt: { gte: new Date() } }, orderBy: { startAt: 'asc' }, take: 1, include: { location: true } },
        flights: { where: { direction: 'OUTBOUND', status: { not: 'CANCELLED' } }, orderBy: { departureAt: 'asc' }, take: 1 },
        accommodations: { where: { status: { not: 'CANCELLED' } }, orderBy: { checkIn: 'asc' }, take: 1 },
      },
    }),
    getClinicSettings(),
  ]);
  if (!client) throw notFound('client');
  const locale = localeFor(lang);
  const fmt = (d?: Date | null) => (d ? new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short', timeZone: CLINIC_TIMEZONE }).format(d) : '—');
  const fmtDate = (d?: Date | null) => (d ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(d) : '—');
  const appt = client.appointments[0];
  const flight = client.flights[0];
  const hotel = client.accommodations[0];
  const vars: Record<string, string> = {
    firstName: client.firstName,
    lastName: client.lastName,
    reference: client.reference,
    clinicName: clinic.clinicName,
    clinicPhone: clinic.clinicPhone ?? '',
    appointmentDate: fmt(appt?.startAt),
    appointmentLocation: appt?.location?.name ?? '',
    flightNumber: flight?.flightNumber ?? '',
    departureDate: fmt(flight?.departureAt),
    departureAirport: flight?.departureAirport ?? '',
    arrivalDate: fmt(flight?.arrivalAt),
    arrivalAirport: flight?.arrivalAirport ?? '',
    hotelName: hotel?.name ?? '',
    checkIn: fmtDate(hotel?.checkIn),
    checkOut: fmtDate(hotel?.checkOut),
  };
  return { client, vars };
}

export const fillTemplate = (text: string, vars: Record<string, string>) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => vars[k] ?? '');

/** Template by key in the client's language, falling back to French, then English. */
export async function findTemplate(key: string, lang: Language) {
  for (const l of [lang, 'fr', 'en'] as Language[]) {
    const t = await prisma.messageTemplate.findUnique({ where: { key_language: { key, language: l } } });
    if (t?.isActive) return t;
  }
  return null;
}
