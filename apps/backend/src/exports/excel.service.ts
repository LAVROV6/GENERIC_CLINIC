import ExcelJS from 'exceljs';
import { formatPhoneInternational, type ClientListQuery, type Language } from '@ivf/shared';
import { CLINIC_TIMEZONE } from '@ivf/shared';
import { prisma, type Prisma } from '../db';
import { buildClientWhere } from '../clients/clients.service';
import { computePendingActions } from '../tasks/pending.service';
import { enumLabel, label } from '../reports/labels';
import { countryName } from '../reports/pdf.service';

export type ExportScope = 'all' | 'pending_confirmations' | 'confirmed_bookings';

const H: Record<Language, Record<string, string>> = {
  fr: {
    allClients: 'Tous les clients', appointments: 'Rendez-vous', treatments: 'Traitements', flights: 'Vols', accommodation: 'Hébergement',
    transfers: 'Transferts aéroport', pending: 'Actions en attente', summary: 'Statistiques', firstName: 'Prénom', lastName: 'Nom',
    gender: 'Genre', metric: 'Indicateur', value: 'Valeur', clientRef: 'Réf. client', client: 'Client', start: 'Début',
    action: 'Action', severity: 'Priorité', confirmedAt: 'Confirmé le', notes: 'Notes', archived: 'Archivé',
    totalClients: 'Nombre de clients', byStatus: 'Clients par statut', byLanguage: 'Clients par langue', byCountry: 'Clients par pays de résidence',
    byTreatment: 'Clients par traitement', apptByStatus: 'Rendez-vous par statut', flightByStatus: 'Vols par statut', generatedAt: 'Généré le',
  },
  en: {
    allClients: 'All Clients', appointments: 'Appointments', treatments: 'Treatments', flights: 'Flight Bookings', accommodation: 'Accommodation',
    transfers: 'Airport Transfers', pending: 'Pending Actions', summary: 'Summary Statistics', firstName: 'First name', lastName: 'Last name',
    gender: 'Gender', metric: 'Metric', value: 'Value', clientRef: 'Client ref.', client: 'Client', start: 'Start',
    action: 'Action', severity: 'Priority', confirmedAt: 'Confirmed on', notes: 'Notes', archived: 'Archived',
    totalClients: 'Total clients', byStatus: 'Clients by status', byLanguage: 'Clients by preferred language', byCountry: 'Clients by country of residence',
    byTreatment: 'Clients by treatment', apptByStatus: 'Appointments by status', flightByStatus: 'Flights by status', generatedAt: 'Generated at',
  },
  ar: {
    allClients: 'جميع العملاء', appointments: 'المواعيد', treatments: 'العلاجات', flights: 'حجوزات الطيران', accommodation: 'الإقامة',
    transfers: 'النقل من المطار', pending: 'الإجراءات المعلقة', summary: 'إحصائيات موجزة', firstName: 'الاسم الأول', lastName: 'اسم العائلة',
    gender: 'الجنس', metric: 'المؤشر', value: 'القيمة', clientRef: 'مرجع العميل', client: 'العميل', start: 'البداية',
    action: 'الإجراء', severity: 'الأولوية', confirmedAt: 'تاريخ التأكيد', notes: 'ملاحظات', archived: 'مؤرشف',
    totalClients: 'إجمالي العملاء', byStatus: 'العملاء حسب الحالة', byLanguage: 'العملاء حسب اللغة', byCountry: 'العملاء حسب بلد الإقامة',
    byTreatment: 'العملاء حسب العلاج', apptByStatus: 'المواعيد حسب الحالة', flightByStatus: 'الرحلات حسب الحالة', generatedAt: 'تاريخ الإنشاء',
  },
  tr: {
    allClients: 'Tüm hastalar', appointments: 'Randevular', treatments: 'Tedaviler', flights: 'Uçuş rezervasyonları', accommodation: 'Konaklama',
    transfers: 'Havalimanı transferleri', pending: 'Bekleyen işlemler', summary: 'Özet istatistikler', firstName: 'Ad', lastName: 'Soyad',
    gender: 'Cinsiyet', metric: 'Gösterge', value: 'Değer', clientRef: 'Hasta ref.', client: 'Hasta', start: 'Başlangıç',
    action: 'İşlem', severity: 'Öncelik', confirmedAt: 'Onay tarihi', notes: 'Notlar', archived: 'Arşivlendi',
    totalClients: 'Toplam hasta', byStatus: 'Duruma göre hastalar', byLanguage: 'Dile göre hastalar', byCountry: 'İkamet ülkesine göre hastalar',
    byTreatment: 'Tedaviye göre hastalar', apptByStatus: 'Duruma göre randevular', flightByStatus: 'Duruma göre uçuşlar', generatedAt: 'Oluşturulma',
  },
};

const STATUS_FILL: Record<string, string> = {
  CONFIRMED: 'FFD1FADF', COMPLETED: 'FFD1FADF', PAID: 'FFD1FADF', DONE: 'FFD1FADF',
  REQUESTED: 'FFFEF0C7', PENDING_CONFIRMATION: 'FFFEF0C7', PENDING: 'FFFEF0C7', BOOKING_PENDING: 'FFFEF0C7', BOOKED: 'FFE0EAFF', RESCHEDULED: 'FFFEF0C7', CHANGED: 'FFFEF0C7',
  CANCELLED: 'FFFEE4E2', NO_SHOW: 'FFFEE4E2', NOT_BOOKED: 'FFFEE4E2', NOT_ARRANGED: 'FFFEE4E2', high: 'FFFEE4E2', medium: 'FFFEF0C7',
};

interface Col { header: string; key: string; width: number; type?: 'date' | 'datetime' | 'status' }

function addSheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: Record<string, unknown>[], rtl: boolean) {
  const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1, rightToLeft: rtl }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  for (const r of rows) ws.addRow(r);
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E2A33' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 22;
  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.type === 'date') col.numFmt = 'dd/mm/yyyy';
    if (c.type === 'datetime') col.numFmt = 'dd/mm/yyyy hh:mm';
  });
  // Status highlighting: colour cells by their raw status value (kept in a hidden map).
  rows.forEach((r, ri) => {
    cols.forEach((c, ci) => {
      if (c.type !== 'status') return;
      const raw = (r[`__raw_${c.key}`] as string) ?? '';
      const fill = STATUS_FILL[raw];
      if (fill) ws.getRow(ri + 2).getCell(ci + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    });
  });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

/** Excel date cells must be local-time Date objects; convert to Cyprus wall-clock time. */
const cyprusTime = (d?: Date | null) => {
  if (!d) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: CLINIC_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')));
};
const dateOnly = (d?: Date | null) => (d ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) : null);

export async function buildWorkbook(opts: { lang: Language; clientIds?: string[]; filters?: Partial<ClientListQuery>; scope: ExportScope; includePayments: boolean }) {
  const { lang, scope } = opts;
  const h = (k: string) => H[lang][k] ?? label(lang, k);
  const e = (v?: string | null) => enumLabel(lang, v);
  const where: Prisma.ClientWhereInput = opts.clientIds?.length ? { id: { in: opts.clientIds } } : buildClientWhere(opts.filters ?? {});
  const cName = (c?: { iso2: string; nameFr: string; nameEn: string; nameAr: string } | null) => (c ? countryName(lang, c) : '');

  const apptStatuses = scope === 'pending_confirmations' ? ['REQUESTED', 'PENDING_CONFIRMATION', 'RESCHEDULED'] : scope === 'confirmed_bookings' ? ['CONFIRMED'] : undefined;
  const flightStatuses = scope === 'pending_confirmations' ? ['NOT_BOOKED', 'BOOKING_PENDING', 'BOOKED', 'CHANGED'] : scope === 'confirmed_bookings' ? ['CONFIRMED'] : undefined;
  const arrStatuses = scope === 'pending_confirmations' ? ['NOT_ARRANGED', 'PENDING'] : scope === 'confirmed_bookings' ? ['CONFIRMED'] : undefined;

  const clients = await prisma.client.findMany({
    where,
    orderBy: { reference: 'asc' },
    include: {
      nationality: true, residenceCountry: true, assignedCoordinator: { select: { name: true } },
      treatments: { include: { treatmentType: true } },
      appointments: { where: apptStatuses ? { status: { in: apptStatuses as never[] } } : {}, include: { doctor: true, location: true, treatmentType: true }, orderBy: { startAt: 'asc' } },
      flights: { where: flightStatuses ? { status: { in: flightStatuses as never[] } } : {}, include: { departureCountry: true }, orderBy: { departureAt: 'asc' } },
      accommodations: { where: arrStatuses ? { status: { in: arrStatuses as never[] } } : {}, orderBy: { checkIn: 'asc' } },
      transfers: { where: arrStatuses ? { status: { in: arrStatuses as never[] } } : {}, orderBy: { pickupAt: 'asc' } },
    },
  });
  const ids = new Set(clients.map((c) => c.id));
  const tName = (t: { nameFr: string; nameEn: string; nameAr: string }) => (lang === 'fr' ? t.nameFr : lang === 'ar' ? t.nameAr : t.nameEn);
  const rtl = lang === 'ar';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'IVF Client Coordination';
  wb.created = new Date();

  const ref = (c: { reference: string; firstName: string; lastName: string }) => ({ ref: c.reference, client: `${c.firstName} ${c.lastName}` });

  addSheet(wb, h('allClients'), [
    { header: label(lang, 'reference'), key: 'ref', width: 15 },
    { header: h('lastName'), key: 'lastName', width: 18 },
    { header: h('firstName'), key: 'firstName', width: 18 },
    { header: label(lang, 'dob'), key: 'dob', width: 13, type: 'date' },
    { header: label(lang, 'nationality'), key: 'nationality', width: 18 },
    { header: label(lang, 'residence'), key: 'residence', width: 18 },
    { header: label(lang, 'city'), key: 'city', width: 15 },
    { header: label(lang, 'preferredLanguage'), key: 'language', width: 12 },
    { header: label(lang, 'email'), key: 'email', width: 26 },
    { header: label(lang, 'phone'), key: 'phone', width: 18 },
    { header: label(lang, 'whatsapp'), key: 'whatsapp', width: 18 },
    { header: label(lang, 'treatmentType'), key: 'treatment', width: 22 },
    { header: label(lang, 'status'), key: 'status', width: 14, type: 'status' },
    { header: label(lang, 'stage'), key: 'stage', width: 22 },
    { header: label(lang, 'pathway'), key: 'pathway', width: 22 },
    { header: label(lang, 'coordinator'), key: 'coordinator', width: 18 },
    { header: label(lang, 'source'), key: 'source', width: 16 },
    { header: label(lang, 'registered'), key: 'registered', width: 13, type: 'date' },
    { header: h('archived'), key: 'archived', width: 10 },
  ], clients.map((c) => ({
    ref: c.reference, lastName: c.lastName, firstName: c.firstName, dob: dateOnly(c.dateOfBirth), nationality: cName(c.nationality),
    residence: cName(c.residenceCountry), city: c.city, language: e(c.preferredLanguage), email: c.email,
    phone: formatPhoneInternational(c.phone), whatsapp: formatPhoneInternational(c.whatsapp),
    treatment: c.treatments.map((t) => tName(t.treatmentType)).join(', '), status: e(c.status), __raw_status: c.status,
    stage: e(c.journeyStage), pathway: c.treatmentPathway ? e(c.treatmentPathway) : '', coordinator: c.assignedCoordinator?.name, source: c.source, registered: dateOnly(c.registeredAt),
    archived: c.archivedAt ? label(lang, 'yes') : label(lang, 'no'),
  })), rtl);

  addSheet(wb, h('appointments'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: h('start'), key: 'start', width: 17, type: 'datetime' }, { header: label(lang, 'duration'), key: 'duration', width: 10 },
    { header: label(lang, 'type'), key: 'type', width: 22 }, { header: label(lang, 'treatmentType'), key: 'treatment', width: 20 },
    { header: label(lang, 'doctor'), key: 'doctor', width: 18 }, { header: label(lang, 'location'), key: 'location', width: 18 },
    { header: label(lang, 'status'), key: 'status', width: 20, type: 'status' }, { header: h('confirmedAt'), key: 'confirmedAt', width: 17, type: 'datetime' },
  ], clients.flatMap((c) => c.appointments.map((a) => ({
    ...ref(c), start: cyprusTime(a.startAt), duration: a.durationMinutes, type: a.appointmentType, treatment: a.treatmentType ? tName(a.treatmentType) : '',
    doctor: a.doctor?.name, location: a.location?.name, status: e(a.status), __raw_status: a.status, confirmedAt: cyprusTime(a.confirmedAt),
  }))), rtl);

  addSheet(wb, h('treatments'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: label(lang, 'treatmentType'), key: 'treatment', width: 24 }, { header: label(lang, 'status'), key: 'status', width: 16, type: 'status' },
    { header: label(lang, 'plannedDate'), key: 'planned', width: 14, type: 'date' },
  ], clients.flatMap((c) => c.treatments.map((t) => ({ ...ref(c), treatment: tName(t.treatmentType), status: e(t.status), __raw_status: t.status, planned: dateOnly(t.plannedDate) }))), rtl);

  addSheet(wb, h('flights'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: label(lang, 'direction'), key: 'direction', width: 10 }, { header: label(lang, 'airline'), key: 'airline', width: 16 },
    { header: label(lang, 'flight'), key: 'flight', width: 10 }, { header: label(lang, 'from'), key: 'from', width: 16 },
    { header: label(lang, 'to'), key: 'to', width: 16 }, { header: label(lang, 'departure'), key: 'dep', width: 17, type: 'datetime' },
    { header: label(lang, 'arrival'), key: 'arr', width: 17, type: 'datetime' }, { header: label(lang, 'bookingRef'), key: 'booking', width: 14 },
    { header: label(lang, 'status'), key: 'status', width: 18, type: 'status' }, { header: h('confirmedAt'), key: 'confirmedAt', width: 17, type: 'datetime' },
  ], clients.flatMap((c) => c.flights.map((f) => ({
    ...ref(c), direction: label(lang, f.direction === 'OUTBOUND' ? 'outbound' : 'return'), airline: f.airline, flight: f.flightNumber,
    from: f.departureAirport, to: f.arrivalAirport, dep: cyprusTime(f.departureAt), arr: cyprusTime(f.arrivalAt), booking: f.bookingReference,
    status: e(f.status), __raw_status: f.status, confirmedAt: cyprusTime(f.confirmedAt),
  }))), rtl);

  addSheet(wb, h('accommodation'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: label(lang, 'hotel'), key: 'name', width: 24 }, { header: label(lang, 'checkIn'), key: 'in', width: 13, type: 'date' },
    { header: label(lang, 'checkOut'), key: 'out', width: 13, type: 'date' }, { header: label(lang, 'bookingRef'), key: 'booking', width: 14 },
    { header: label(lang, 'status'), key: 'status', width: 16, type: 'status' },
  ], clients.flatMap((c) => c.accommodations.map((a) => ({ ...ref(c), name: a.name, in: dateOnly(a.checkIn), out: dateOnly(a.checkOut), booking: a.bookingReference, status: e(a.status), __raw_status: a.status }))), rtl);

  addSheet(wb, h('transfers'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: label(lang, 'type'), key: 'type', width: 12 }, { header: label(lang, 'pickup'), key: 'pickup', width: 17, type: 'datetime' },
    { header: label(lang, 'pickupLocation'), key: 'loc', width: 20 }, { header: label(lang, 'destination'), key: 'dest', width: 20 },
    { header: label(lang, 'provider'), key: 'provider', width: 18 }, { header: label(lang, 'status'), key: 'status', width: 16, type: 'status' },
  ], clients.flatMap((c) => c.transfers.map((t) => ({ ...ref(c), type: e(t.type), pickup: cyprusTime(t.pickupAt), loc: t.pickupLocation, dest: t.destination, provider: t.provider, status: e(t.status), __raw_status: t.status }))), rtl);

  const pending = (await computePendingActions()).filter((p) => ids.has(p.clientId) && p.type !== 'upcoming_appointment');
  addSheet(wb, h('pending'), [
    { header: h('clientRef'), key: 'ref', width: 15 }, { header: h('client'), key: 'client', width: 24 },
    { header: h('action'), key: 'action', width: 30 }, { header: h('severity'), key: 'severity', width: 12, type: 'status' },
    { header: label(lang, 'due'), key: 'due', width: 17, type: 'datetime' },
  ], pending.map((p) => ({ ref: p.client.reference, client: `${p.client.firstName} ${p.client.lastName}`, action: p.type.replace(/_/g, ' '), severity: p.severity, __raw_severity: p.severity, due: cyprusTime(p.dueAt) })), rtl);

  // Summary statistics
  const count = <T,>(arr: T[], key: (x: T) => string) => arr.reduce<Record<string, number>>((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});
  const rows: Record<string, unknown>[] = [
    { metric: h('generatedAt'), value: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC' },
    { metric: h('totalClients'), value: clients.length },
    {},
    { metric: h('byStatus') },
    ...Object.entries(count(clients, (c) => c.status)).map(([k, v]) => ({ metric: `   ${e(k)}`, value: v })),
    {},
    { metric: h('byLanguage') },
    ...Object.entries(count(clients, (c) => c.preferredLanguage)).map(([k, v]) => ({ metric: `   ${e(k)}`, value: v })),
    {},
    { metric: h('byCountry') },
    ...Object.entries(count(clients, (c) => cName(c.residenceCountry) || '—')).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ metric: `   ${k}`, value: v })),
    {},
    { metric: h('byTreatment') },
    ...Object.entries(count(clients.flatMap((c) => c.treatments), (t) => tName(t.treatmentType))).map(([k, v]) => ({ metric: `   ${k}`, value: v })),
    {},
    { metric: h('apptByStatus') },
    ...Object.entries(count(clients.flatMap((c) => c.appointments), (a) => a.status)).map(([k, v]) => ({ metric: `   ${e(k)}`, value: v })),
    {},
    { metric: h('flightByStatus') },
    ...Object.entries(count(clients.flatMap((c) => c.flights), (f) => f.status)).map(([k, v]) => ({ metric: `   ${e(k)}`, value: v })),
  ];
  const ws = addSheet(wb, h('summary'), [{ header: h('metric'), key: 'metric', width: 40 }, { header: h('value'), key: 'value', width: 18 }], rows, rtl);
  ws.autoFilter = undefined as never;
  ws.eachRow((r, i) => { if (i > 1 && r.getCell(2).value === null && r.getCell(1).value) r.font = { bold: true }; });

  return wb;
}
