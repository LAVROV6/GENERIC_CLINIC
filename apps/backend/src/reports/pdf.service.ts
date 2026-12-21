import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { formatPhoneInternational, type Language } from '@ivf/shared';
import { CLINIC_TIMEZONE } from '@ivf/shared';
import { config } from '../config';
import { prisma } from '../db';
import { notFound } from '../common/errors';
import { getClinicSettings, getReadinessConfig } from '../settings/settings.service';
import { clientReadiness } from '../clients/clients.service';
import { computePendingActions } from '../tasks/pending.service';
import { hasArabic, visualWordOrder } from './bidi';
import { enumLabel, label, localeFor } from './labels';

export type ReportTemplate = 'itinerary' | 'internal' | 'appointments';
export interface ReportOptions {
  language: Language;
  template: ReportTemplate;
  /** Only users with payments:read get payment data in internal reports. */
  includePayments: boolean;
}

const here = path.dirname(fileURLToPath(import.meta.url));
function fontDir() {
  const candidates = [config.PDF_FONT_DIR, path.resolve(here, '../../assets/fonts'), path.resolve(here, '../assets/fonts'), path.resolve(process.cwd(), 'assets/fonts'), path.resolve(process.cwd(), 'apps/backend/assets/fonts')];
  const found = candidates.find((d) => d && fs.existsSync(path.join(d, 'DejaVuSans.ttf')));
  if (!found) throw new Error('PDF fonts not found (DejaVuSans.ttf). Set PDF_FONT_DIR.');
  return found;
}

const C = { primary: '#0e2a33', text: '#1f2933', muted: '#61707d', line: '#d5dde3', zebra: '#f3f6f8', header: '#e6eef1' };
const PAGE_TOP = 105;
const PAGE_BOTTOM_MARGIN = 60;

// ─────────────────────────── Data loading ───────────────────────────
export async function loadReportData(clientId: string) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      nationality: true,
      residenceCountry: true,
      assignedCoordinator: { select: { name: true } },
      treatments: { include: { treatmentType: true }, orderBy: { createdAt: 'desc' } },
      appointments: { include: { doctor: true, location: true, treatmentType: true }, orderBy: { startAt: 'asc' } },
      flights: { include: { departureCountry: true }, orderBy: [{ direction: 'asc' }, { departureAt: 'asc' }] },
      accommodations: { orderBy: { checkIn: 'asc' } },
      transfers: { orderBy: { pickupAt: 'asc' } },
      documents: { where: { archivedAt: null }, select: { category: true, status: true, isConfidential: true } },
      tasks: { where: { status: 'OPEN' }, orderBy: { dueDate: 'asc' } },
      payments: { orderBy: { createdAt: 'desc' } },
      partner: { select: { firstName: true, lastName: true, reference: true } },
    },
  });
  if (!client) throw notFound('client');
  return client;
}
type ReportClient = Awaited<ReturnType<typeof loadReportData>>;

// ─────────────────────────── Writer ───────────────────────────
export class Writer {
  y = PAGE_TOP;
  readonly left: number;
  readonly width: number;
  readonly fonts: { regular: string; bold: string };

  constructor(public doc: PDFKit.PDFDocument, public lang: Language) {
    this.left = doc.page.margins.left;
    this.width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const dir = fontDir();
    this.fonts = { regular: path.join(dir, 'DejaVuSans.ttf'), bold: path.join(dir, 'DejaVuSans-Bold.ttf') };
    doc.registerFont('R', this.fonts.regular);
    doc.registerFont('B', this.fonts.bold);
  }
  get rtl() { return this.lang === 'ar'; }
  t(key: string) { return label(this.lang, key); }
  e(v?: string | null) { return enumLabel(this.lang, v); }

  private wrap(str: string, width: number): string[] {
    const lines: string[] = [];
    for (const para of str.split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      let cur = '';
      const pieces: string[] = [];
      for (const w of words) {
        if (this.doc.widthOfString(w) <= width) { pieces.push(w); continue; }
        let chunk = '';
        for (const ch of w) {
          if (this.doc.widthOfString(chunk + ch) > width && chunk) { pieces.push(chunk); chunk = ch; } else chunk += ch;
        }
        if (chunk) pieces.push(chunk);
      }
      for (const w of pieces) {
        const next = cur ? `${cur} ${w}` : w;
        if (this.doc.widthOfString(next) <= width || !cur) cur = next;
        else { lines.push(cur); cur = w; }
      }
      lines.push(cur);
    }
    return lines;
  }

  /** Draws text that may contain Arabic; returns the height used. */
  text(str: string, x: number, y: number, width: number, o: { bold?: boolean; size?: number; color?: string; align?: 'left' | 'right' | 'center' } = {}) {
    const doc = this.doc;
    doc.font(o.bold ? 'B' : 'R').fontSize(o.size ?? 9.5).fillColor(o.color ?? C.text);
    const value = str || '—';
    const align = o.align ?? (this.rtl ? 'right' : 'left');
    if (!this.rtl && !hasArabic(value)) {
      doc.text(value, x, y, { width, align });
      return doc.heightOfString(value, { width });
    }
    const baseRtl = this.rtl || /^[^A-Za-z0-9]*[؀-ۿ]/.test(value);
    const lineH = doc.currentLineHeight(true);
    const lines = this.wrap(value, width);
    const effAlign = baseRtl && align === 'left' ? 'right' : align;
    const spaceW = doc.widthOfString(' ');
    lines.forEach((ln, i) => {
      // Draw word by word in visual order: fontkit shapes each Arabic word, we control the spacing.
      const words = visualWordOrder(ln, baseRtl).split(' ').filter(Boolean);
      const widths = words.map((w) => doc.widthOfString(w));
      const total = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(words.length - 1, 0);
      let cx = effAlign === 'right' ? x + width - total : effAlign === 'center' ? x + (width - total) / 2 : x;
      words.forEach((w, j) => {
        doc.text(w, cx, y + i * lineH, { lineBreak: false });
        cx += widths[j] + spaceW;
      });
    });
    return lines.length * lineH;
  }

  measure(str: string, width: number, o: { bold?: boolean; size?: number } = {}) {
    this.doc.font(o.bold ? 'B' : 'R').fontSize(o.size ?? 9.5);
    const value = str || '—';
    if (!this.rtl && !hasArabic(value)) return this.doc.heightOfString(value, { width });
    return this.wrap(value, width).length * this.doc.currentLineHeight(true);
  }

  ensure(h: number) {
    if (this.y + h > this.doc.page.height - PAGE_BOTTOM_MARGIN) {
      this.doc.addPage();
      this.y = PAGE_TOP;
    }
  }

  section(title: string) {
    this.ensure(50);
    this.y += 10;
    this.text(title, this.left, this.y, this.width, { bold: true, size: 12, color: C.primary });
    this.y += 18;
    this.doc.moveTo(this.left, this.y).lineTo(this.left + this.width, this.y).lineWidth(0.8).strokeColor(C.primary).stroke();
    this.y += 7;
  }

  note(str: string) {
    const h = this.measure(str, this.width, { size: 8.5 });
    this.ensure(h + 4);
    this.text(str, this.left, this.y, this.width, { size: 8.5, color: C.muted });
    this.y += h + 4;
  }

  /** Label/value pairs in two columns. */
  kv(pairs: [string, string | null | undefined][]) {
    const colW = this.width / 2;
    const labelW = 105;
    for (let i = 0; i < pairs.length; i += 2) {
      const row = pairs.slice(i, i + 2);
      const h = Math.max(...row.map(([, v]) => this.measure(v ?? '—', colW - labelW - 8)), 12) + 4;
      this.ensure(h);
      row.forEach(([k, v], j) => {
        const colX = this.rtl ? this.left + this.width - (j + 1) * colW : this.left + j * colW;
        const labelX = this.rtl ? colX + colW - labelW : colX;
        const valueX = this.rtl ? colX : colX + labelW;
        this.text(k, labelX, this.y, labelW - 4, { size: 8.5, color: C.muted });
        this.text(v ?? '—', valueX, this.y, colW - labelW - 8);
      });
      this.y += h;
    }
  }

  table(cols: { label: string; width: number }[], rows: string[][]) {
    if (!rows.length) {
      this.note(this.t('none'));
      return;
    }
    const total = cols.reduce((s, c) => s + c.width, 0);
    const widths = cols.map((c) => (c.width / total) * this.width);
    const xs: number[] = [];
    let acc = 0;
    for (const w of widths) { xs.push(this.rtl ? this.left + this.width - acc - w : this.left + acc); acc += w; }
    const pad = 4;
    const header = () => {
      const h = Math.max(...cols.map((c, i) => this.measure(c.label, widths[i] - pad * 2, { bold: true, size: 8.5 }))) + pad * 2;
      this.ensure(h + 18);
      this.doc.rect(this.left, this.y, this.width, h).fill(C.header);
      cols.forEach((c, i) => this.text(c.label, xs[i] + pad, this.y + pad, widths[i] - pad * 2, { bold: true, size: 8.5, color: C.primary }));
      this.y += h;
    };
    header();
    rows.forEach((r, ri) => {
      const h = Math.max(...r.map((v, i) => this.measure(v, widths[i] - pad * 2, { size: 8.8 }))) + pad * 2;
      if (this.y + h > this.doc.page.height - PAGE_BOTTOM_MARGIN) { this.doc.addPage(); this.y = PAGE_TOP; header(); }
      if (ri % 2 === 1) this.doc.rect(this.left, this.y, this.width, h).fill(C.zebra);
      r.forEach((v, i) => this.text(v, xs[i] + pad, this.y + pad, widths[i] - pad * 2, { size: 8.8 }));
      this.doc.moveTo(this.left, this.y + h).lineTo(this.left + this.width, this.y + h).lineWidth(0.4).strokeColor(C.line).stroke();
      this.y += h;
    });
    this.y += 4;
  }
}

// ─────────────────────────── Formatting ───────────────────────────
export type Fmt = ReturnType<typeof fmt>;
export function fmt(lang: Language) {
  const loc = localeFor(lang);
  const dt = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short', timeZone: CLINIC_TIMEZONE });
  const d = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeZone: CLINIC_TIMEZONE });
  const dOnly = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat(loc, { timeStyle: 'short', timeZone: CLINIC_TIMEZONE });
  const money = (v: unknown, cur: string) =>
    v === null || v === undefined ? '—' : new Intl.NumberFormat(loc, { style: 'currency', currency: cur }).format(Number(v));
  return {
    dt: (v?: Date | null) => (v ? dt.format(v) : '—'),
    d: (v?: Date | null) => (v ? d.format(v) : '—'),
    dOnly: (v?: Date | null) => (v ? dOnly.format(v) : '—'),
    time: (v?: Date | null) => (v ? time.format(v) : '—'),
    money,
  };
}
export const countryName = (lang: Language, c?: { iso2: string; nameFr: string; nameEn: string; nameAr: string } | null) =>
  !c ? '—' : lang === 'fr' ? c.nameFr : lang === 'ar' ? c.nameAr : lang === 'tr' ? new Intl.DisplayNames(['tr'], { type: 'region' }).of(c.iso2) ?? c.nameEn : c.nameEn;
/** Treatment categories have FR/EN/AR names; Turkish falls back to English. */
export const treatmentName = (lang: Language, t?: { nameFr: string; nameEn: string; nameAr: string } | null) =>
  t ? (lang === 'fr' ? t.nameFr : lang === 'ar' ? t.nameAr : t.nameEn) : '—';

// ─────────────────────────── Sections ───────────────────────────
function appointmentsTable(w: Writer, c: ReportClient, f: ReturnType<typeof fmt>, opts: { withTreatment: boolean; withStatus: boolean }) {
  const active = c.appointments.filter((a) => opts.withStatus || !['CANCELLED', 'NO_SHOW'].includes(a.status));
  const cols = [
    { label: w.t('date'), width: 1.5 },
    { label: w.t('time'), width: 0.8 },
    { label: w.t('type'), width: 1.6 },
    ...(opts.withTreatment ? [{ label: w.t('treatmentType'), width: 1.3 }] : []),
    { label: w.t('doctor'), width: 1.3 },
    { label: w.t('location'), width: 1.4 },
    { label: w.t('status'), width: 1.3 },
  ];
  w.table(cols, active.map((a) => [
    f.d(a.startAt), f.time(a.startAt), a.appointmentType,
    ...(opts.withTreatment ? [treatmentName(w.lang, a.treatmentType)] : []),
    a.doctor?.name ?? '—', a.location?.name ?? '—', w.e(a.status),
  ]));
}

function flightsTable(w: Writer, c: ReportClient, f: ReturnType<typeof fmt>, includeCancelled: boolean) {
  const flights = c.flights.filter((x) => includeCancelled || x.status !== 'CANCELLED');
  w.table(
    [
      { label: w.t('direction'), width: 0.9 }, { label: w.t('flight'), width: 1.3 }, { label: w.t('from'), width: 1.3 },
      { label: w.t('to'), width: 1.3 }, { label: w.t('departure'), width: 1.5 }, { label: w.t('arrival'), width: 1.5 },
      { label: w.t('bookingRef'), width: 1.25 }, { label: w.t('status'), width: 1.1 },
    ],
    flights.map((x) => [
      w.t(x.direction === 'OUTBOUND' ? 'outbound' : 'return'),
      [x.airline, x.flightNumber].filter(Boolean).join(' ') || '—',
      x.departureAirport ?? '—', x.arrivalAirport ?? '—', f.dt(x.departureAt), f.dt(x.arrivalAt), x.bookingReference ?? '—', w.e(x.status),
    ]),
  );
}

function travelSections(w: Writer, c: ReportClient, f: ReturnType<typeof fmt>, internal: boolean) {
  w.section(w.t('flights'));
  flightsTable(w, c, f, internal);

  const outbound = c.flights.find((x) => x.direction === 'OUTBOUND' && x.status !== 'CANCELLED');
  const ret = c.flights.find((x) => x.direction === 'RETURN' && x.status !== 'CANCELLED');
  w.section(w.t('arrivalDeparture'));
  w.kv([[w.t('arrivalInCyprus'), f.dt(outbound?.arrivalAt)], [w.t('departureFromCyprus'), f.dt(ret?.departureAt)]]);

  w.section(w.t('accommodation'));
  if (!c.accommodationRequired && !c.accommodations.length) w.note(w.t('notRequired'));
  else w.table(
    [{ label: w.t('hotel'), width: 2 }, { label: w.t('checkIn'), width: 1.2 }, { label: w.t('checkOut'), width: 1.2 }, { label: w.t('bookingRef'), width: 1.1 }, { label: w.t('status'), width: 1.1 }],
    c.accommodations.filter((a) => internal || a.status !== 'CANCELLED').map((a) => [
      [a.name, a.address].filter(Boolean).join('\n'), f.dOnly(a.checkIn), f.dOnly(a.checkOut), a.bookingReference ?? '—', w.e(a.status),
    ]),
  );

  w.section(w.t('transfers'));
  if (!c.transferRequired && !c.transfers.length) w.note(w.t('notRequired'));
  else w.table(
    [{ label: w.t('type'), width: 0.9 }, { label: w.t('pickup'), width: 1.4 }, { label: w.t('pickupLocation'), width: 1.5 }, { label: w.t('destination'), width: 1.5 }, { label: w.t('provider'), width: 1.2 }, { label: w.t('status'), width: 1 }],
    c.transfers.filter((t) => internal || t.status !== 'CANCELLED').map((t) => [
      w.e(t.type), f.dt(t.pickupAt), t.pickupLocation ?? '—', t.destination ?? '—', t.provider ?? '—', w.e(t.status),
    ]),
  );
}

async function documentChecklist(w: Writer, c: ReportClient, internal: boolean) {
  const cfg = await getReadinessConfig();
  const cats = Array.from(new Set([...cfg.requiredDocumentCategories, ...c.documents.filter((d) => internal || !d.isConfidential).map((d) => d.category)]))
    .filter((cat) => internal || cat !== 'CONSENT');
  w.section(w.t('documents'));
  w.table(
    [{ label: w.t('type'), width: 2 }, { label: w.t('status'), width: 1 }],
    cats.map((cat) => {
      const ok = c.documents.some((d) => d.category === cat && (d.status === 'RECEIVED' || d.status === 'VERIFIED') && (internal || !d.isConfidential));
      return [w.e(cat), ok ? w.t('received') : w.t('missing')];
    }),
  );
}

// ─────────────────────────── Document assembly ───────────────────────────
export interface PdfMeta {
  lang: Language;
  /** Main title shown under the clinic name, e.g. "Itinéraire de voyage · IVF-2026-0001" */
  subtitle: string;
  confidential?: boolean;
  layout?: 'portrait' | 'landscape';
}

/** Creates an A4 PDF with the clinic header, footer and page numbers on every page. */
export async function buildPdf(meta: PdfMeta, build: (w: Writer, f: Fmt) => Promise<void> | void): Promise<Buffer> {
  const clinic = await getClinicSettings();
  const lang = meta.lang;
  const f = fmt(lang);
  const doc = new PDFDocument({
    size: 'A4',
    layout: meta.layout ?? 'portrait',
    margins: { top: 40, bottom: 40, left: 45, right: 45 },
    bufferPages: true,
    info: { Title: meta.subtitle, Author: clinic.clinicName, Creator: 'IVF Client Coordination' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const w = new Writer(doc, lang);
  await build(w, f);

  // Header & footer on every page
  const range = doc.bufferedPageRange();
  // Clinic logo: CLINIC_LOGO_PATH, or apps/backend/assets/clinic-logo.png (PNG/JPG only — convert .webp first).
  const logo = [config.CLINIC_LOGO_PATH, path.resolve(here, '../../assets/clinic-logo.png'), path.resolve(here, '../assets/clinic-logo.png')]
    .find((p): p is string => !!p && fs.existsSync(p)) ?? null;
  const generated = `${label(lang, 'generated')} ${f.dt(new Date())}`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const saveBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const L = w.left;
    const W = w.width;
    let textX = L;
    if (logo) {
      try {
        doc.image(logo, w.rtl ? L + W - 48 : L, 32, { fit: [48, 48] });
        textX = w.rtl ? L : L + 58;
      } catch { /* ignore unreadable logo */ }
    }
    const textW = logo ? W - 58 : W;
    w.text(clinic.clinicName, textX, 36, textW, { bold: true, size: 15, color: C.primary });
    w.text(meta.subtitle, textX, 58, textW, { size: 10, color: C.muted });
    if (meta.confidential) w.text(label(lang, 'confidential'), textX, 72, textW, { size: 8, color: '#b42318' });
    doc.moveTo(L, 90).lineTo(L + W, 90).lineWidth(1.2).strokeColor(C.primary).stroke();

    const fy = doc.page.height - 38;
    doc.moveTo(L, fy - 6).lineTo(L + W, fy - 6).lineWidth(0.5).strokeColor(C.line).stroke();
    const pageText = `${label(lang, 'page')} ${i - range.start + 1} ${label(lang, 'of')} ${range.count}`;
    w.text(generated, w.rtl ? L + W / 2 : L, fy, W / 2, { size: 8, color: C.muted, align: w.rtl ? 'right' : 'left' });
    w.text(pageText, w.rtl ? L : L + W / 2, fy, W / 2, { size: 8, color: C.muted, align: w.rtl ? 'left' : 'right' });
    doc.page.margins.bottom = saveBottom;
  }
  doc.end();
  return done;
}

export async function renderClientPdf(clientId: string, opts: ReportOptions): Promise<Buffer> {
  const c = await loadReportData(clientId);
  const clinic = await getClinicSettings();
  const lang = opts.language;
  return buildPdf(
    { lang, subtitle: `${label(lang, opts.template)} · ${c.reference}`, confidential: opts.template === 'internal' },
    async (w, f) => {
      const name = `${c.firstName} ${c.lastName}`;

      // Client identification block
      w.section(w.t('clientInfo'));
      const base: [string, string | null][] = [
        [w.t('reference'), c.reference],
        [w.t('name'), name],
        [w.t('nationality'), countryName(lang, c.nationality)],
        [w.t('residence'), [countryName(lang, c.residenceCountry), c.city].filter((x) => x && x !== '—').join(', ') || '—'],
        [w.t('preferredLanguage'), w.e(c.preferredLanguage)],
        [w.t('pathway'), c.treatmentPathway ? w.e(c.treatmentPathway) : '—'],
      ];
      if (opts.template === 'internal') {
        base.push([w.t('dob'), f.dOnly(c.dateOfBirth)], [w.t('status'), w.e(c.status)], [w.t('stage'), w.e(c.journeyStage)], [w.t('coordinator'), c.assignedCoordinator?.name ?? '—'], [w.t('registered'), f.d(c.registeredAt)], [w.t('source'), c.source ?? '—']);
      }
      w.kv(base);

      w.section(w.t('contact'));
      const contact: [string, string | null][] = [
        [w.t('email'), c.email], [w.t('phone'), formatPhoneInternational(c.phone) || '—'], [w.t('whatsapp'), formatPhoneInternational(c.whatsapp) || '—'],
      ];
      if (opts.template === 'internal') contact.push([w.t('emergency'), [c.emergencyContactName, formatPhoneInternational(c.emergencyContactPhone)].filter(Boolean).join(' — ') || '—']);
      w.kv(contact);

      if (opts.template === 'itinerary') {
        w.section(w.t('apptSection'));
        appointmentsTable(w, c, f, { withTreatment: false, withStatus: false });
        travelSections(w, c, f, false);
        await documentChecklist(w, c, false);
        w.section(w.t('clinicContact'));
        w.kv([[clinic.clinicName, [clinic.clinicAddress, clinic.clinicPhone, clinic.clinicEmail].filter(Boolean).join(' · ') || '—']]);
      } else if (opts.template === 'appointments') {
        w.section(w.t('apptSection'));
        appointmentsTable(w, c, f, { withTreatment: true, withStatus: true });
      } else {
        w.section(w.t('treatment'));
        w.table(
          [{ label: w.t('treatmentType'), width: 2 }, { label: w.t('status'), width: 1 }, { label: w.t('plannedDate'), width: 1 }],
          c.treatments.map((t) => [treatmentName(lang, t.treatmentType), w.e(t.status), f.dOnly(t.plannedDate)]),
        );
        w.section(w.t('apptSection'));
        appointmentsTable(w, c, f, { withTreatment: true, withStatus: true });
        travelSections(w, c, f, true);
        await documentChecklist(w, c, true);

        const readiness = await clientReadiness(c.id);
        w.section(`${w.t('readiness')} — ${readiness.percentage}%`);
        w.note(w.t('readinessNote'));

        const pending = (await computePendingActions({ clientId: c.id })).filter((p) => p.type !== 'upcoming_appointment');
        w.section(w.t('tasks'));
        w.table(
          [{ label: w.t('tasks'), width: 3 }, { label: w.t('due'), width: 1.1 }, { label: w.t('priority'), width: 0.9 }],
          [
            ...c.tasks.map((t) => [t.title, f.d(t.dueDate), w.e(t.priority)]),
            ...pending.map((p) => [`• ${p.type.replace(/_/g, ' ')}`, f.d(p.dueAt), p.severity.toUpperCase()]),
          ],
        );
        if (c.adminNotes) {
          w.section(w.t('notes'));
          w.note(c.adminNotes);
        }
        if (opts.includePayments && c.payments.length) {
          w.section(w.t('payments'));
          w.table(
            [{ label: w.t('price'), width: 1 }, { label: w.t('depositRequired'), width: 1 }, { label: w.t('amountReceived'), width: 1 }, { label: w.t('outstanding'), width: 1 }, { label: w.t('status'), width: 1 }],
            c.payments.map((p) => [
              f.money(p.packagePrice, p.currency), f.money(p.depositRequired, p.currency), f.money(p.amountReceived, p.currency),
              p.packagePrice === null ? '—' : f.money(Number(p.packagePrice) - Number(p.amountReceived), p.currency), w.e(p.status),
            ]),
          );
        }
      }

    },
  );
}

export function reportFileName(reference: string, lastName: string, template: ReportTemplate, lang: Language) {
  const safe = lastName.normalize('NFKD').replace(/[^\w-]+/g, '').slice(0, 40) || 'client';
  return `${reference}_${safe}_${template}_${lang}.pdf`;
}
