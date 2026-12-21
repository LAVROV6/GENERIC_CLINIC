import { clinicDayRange, formatPhoneInternational, type Language } from '@ivf/shared';
import { prisma } from '../db';
import { buildPdf, fmt } from '../reports/pdf.service';
import { enumLabel, label } from '../reports/labels';

export interface DriverRow {
  transferId: string | null;
  clientId: string;
  time: Date | null;
  type: string;
  status: string | null;
  client: string;
  reference: string;
  phone: string;
  passengers: number;
  partner: string | null;
  flight: string;
  pickupLocation: string;
  destination: string;
  provider: string;
  notes: string;
}

/**
 * Everything the drivers need for one day (clinic time): all transfers that day, plus
 * outbound arrivals with no transfer recorded (flagged so the coordinator can fix it).
 */
export async function driverSheet(dateStr: string) {
  const { start, end } = clinicDayRange(dateStr);
  const live = { archivedAt: null };
  const clientSel = {
    select: {
      id: true, reference: true, firstName: true, lastName: true, phone: true, whatsapp: true,
      partner: { select: { firstName: true, lastName: true } },
      flights: { where: { status: { not: 'CANCELLED' as const } }, orderBy: { departureAt: 'asc' as const } },
      accommodations: { where: { status: { not: 'CANCELLED' as const } }, orderBy: { checkIn: 'asc' as const }, take: 1 },
    },
  };
  const [transfers, arrivals] = await Promise.all([
    prisma.airportTransfer.findMany({
      where: { client: live, status: { not: 'CANCELLED' }, pickupAt: { gte: start, lt: end } },
      include: { client: clientSel },
      orderBy: { pickupAt: 'asc' },
    }),
    prisma.flightBooking.findMany({
      where: { client: live, direction: 'OUTBOUND', status: { not: 'CANCELLED' }, arrivalAt: { gte: start, lt: end } },
      include: { client: clientSel },
      orderBy: { arrivalAt: 'asc' },
    }),
  ]);

  const flightFor = (c: (typeof transfers)[number]['client'], type: string, at: Date | null) => {
    const dir = type === 'DEPARTURE' ? 'RETURN' : 'OUTBOUND';
    const candidates = c.flights.filter((f) => f.direction === dir);
    const when = (f: (typeof candidates)[number]) => (dir === 'RETURN' ? f.departureAt : f.arrivalAt)?.getTime() ?? Infinity;
    const near = at ? [...candidates].sort((a, b) => Math.abs(when(a) - at.getTime()) - Math.abs(when(b) - at.getTime()))[0] : candidates[0];
    if (!near) return '';
    const airport = dir === 'RETURN' ? near.departureAirport : near.arrivalAirport;
    return [near.airline, near.flightNumber].filter(Boolean).join(' ') + (airport ? ` (${airport})` : '');
  };
  const row = (c: (typeof transfers)[number]['client']) => ({
    clientId: c.id,
    client: `${c.firstName} ${c.lastName}`,
    reference: c.reference,
    phone: formatPhoneInternational(c.whatsapp ?? c.phone),
    passengers: c.partner ? 2 : 1,
    partner: c.partner ? `${c.partner.firstName} ${c.partner.lastName}` : null,
  });

  const rows: DriverRow[] = transfers.map((t) => ({
    transferId: t.id, time: t.pickupAt, type: t.type, status: t.status, ...row(t.client),
    flight: flightFor(t.client, t.type, t.pickupAt),
    pickupLocation: t.pickupLocation ?? '', destination: t.destination ?? t.client.accommodations[0]?.name ?? '',
    provider: t.provider ?? '', notes: [t.dropOffArrangement, t.notes].filter(Boolean).join(' · '),
  }));
  const covered = new Set(transfers.filter((t) => t.type === 'ARRIVAL').map((t) => t.clientId));
  const missing: DriverRow[] = arrivals.filter((f) => !covered.has(f.clientId)).map((f) => ({
    transferId: null, time: f.arrivalAt, type: 'ARRIVAL', status: null, ...row(f.client),
    flight: [f.airline, f.flightNumber].filter(Boolean).join(' ') + (f.arrivalAirport ? ` (${f.arrivalAirport})` : ''),
    pickupLocation: f.arrivalAirport ?? '', destination: f.client.accommodations[0]?.name ?? '', provider: '', notes: '',
  }));
  return { date: dateStr, rows, missing };
}

/** Plain-text version to paste into a WhatsApp group with the drivers. */
export function driverSheetText(sheet: Awaited<ReturnType<typeof driverSheet>>, lang: Language) {
  const f = fmt(lang);
  const lines = [`*${label(lang, 'driverSheet')} — ${sheet.date}*`, ''];
  if (!sheet.rows.length) lines.push(label(lang, 'noTransfers'));
  for (const r of sheet.rows) {
    lines.push(`🕒 ${f.time(r.time)} · ${enumLabel(lang, r.type)}${r.status === 'CONFIRMED' ? '' : ` (${enumLabel(lang, r.status)})`}`);
    lines.push(`👤 ${r.client}${r.partner ? ` + ${r.partner}` : ''} (${r.passengers} ${label(lang, 'pax')}) — ${r.phone || '—'}`);
    if (r.flight) lines.push(`✈️ ${r.flight}`);
    lines.push(`📍 ${r.pickupLocation || '?'} → ${r.destination || '?'}`);
    if (r.provider) lines.push(`🚗 ${r.provider}`);
    if (r.notes) lines.push(`📝 ${r.notes}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

export async function driverSheetPdf(dateStr: string, lang: Language) {
  const sheet = await driverSheet(dateStr);
  return buildPdf({ lang, subtitle: `${label(lang, 'driverSheet')} · ${sheet.date}`, layout: 'landscape' }, (w, f) => {
    const cols = [
      { label: label(lang, 'time'), width: 0.7 }, { label: label(lang, 'type'), width: 0.8 }, { label: label(lang, 'name'), width: 1.8 },
      { label: label(lang, 'pax'), width: 0.45 }, { label: label(lang, 'clientPhone'), width: 1.3 }, { label: label(lang, 'flightLabel'), width: 1.2 },
      { label: label(lang, 'pickupLocation'), width: 1.4 }, { label: label(lang, 'destination'), width: 1.4 }, { label: label(lang, 'provider'), width: 1 },
      { label: label(lang, 'status'), width: 0.9 },
    ];
    const toRow = (r: DriverRow) => [
      f.time(r.time), enumLabel(lang, r.type), `${r.client}${r.partner ? `\n+ ${r.partner}` : ''}\n${r.reference}`, String(r.passengers), r.phone || '—',
      r.flight || '—', r.pickupLocation || '—', r.destination || '—', r.provider || '—', r.status ? enumLabel(lang, r.status) : '—',
    ];
    w.section(label(lang, 'pickupList'));
    w.table(cols, sheet.rows.map(toRow));
    if (sheet.missing.length) {
      w.section(label(lang, 'arrivalsWithoutTransfer'));
      w.table(cols, sheet.missing.map(toRow));
    }
  });
}
