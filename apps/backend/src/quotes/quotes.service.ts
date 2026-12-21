import { quoteTotal, type Language } from '@ivf/shared';
import { prisma, type Tx } from '../db';
import { notFound } from '../common/errors';
import { buildPdf } from '../reports/pdf.service';
import { enumLabel, label } from '../reports/labels';
import { getClinicSettings } from '../settings/settings.service';

/** QUO-2026-0001 / INV-2026-0001, allocated under an advisory lock (no gaps from races). */
export async function nextQuoteNumber(tx: Tx, kind: 'QUOTE' | 'INVOICE', date = new Date()) {
  const prefix = `${kind === 'QUOTE' ? 'QUO' : 'INV'}-${date.getUTCFullYear()}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'quote_number:' + prefix}))`;
  const last = await tx.quote.findFirst({ where: { number: { startsWith: prefix } }, orderBy: { number: 'desc' }, select: { number: true } });
  const n = last ? parseInt(last.number.slice(prefix.length), 10) + 1 : 1;
  return `${prefix}${String(n).padStart(4, '0')}`;
}

export async function renderQuotePdf(quoteId: string, clientId: string) {
  const q = await prisma.quote.findFirst({
    where: { id: quoteId, clientId },
    include: { client: { include: { residenceCountry: true } } },
  });
  if (!q) throw notFound('quote');
  const clinic = await getClinicSettings();
  const lang = q.language as Language;
  const items = q.items as { description: string; quantity: number; unitPrice: number }[];
  const { subtotal, total } = quoteTotal(items, Number(q.discount));
  const title = q.kind === 'QUOTE' ? label(lang, 'quote') : label(lang, 'invoice');
  const pdf = await buildPdf({ lang, subtitle: `${title} ${q.number}` }, (w, f) => {
    const money = (v: number) => f.money(v, q.currency);
    w.section(`${title} ${q.number}`);
    w.kv([
      [label(lang, 'billTo'), `${q.client.firstName} ${q.client.lastName}`],
      [label(lang, 'reference'), q.client.reference],
      [label(lang, 'issueDate'), f.dOnly(q.issueDate)],
      [label(lang, 'dueDate'), f.dOnly(q.dueDate)],
      [label(lang, 'email'), q.client.email ?? '—'],
      [label(lang, 'status'), enumLabel(lang, q.status)],
    ]);
    w.section(label(lang, 'description'));
    w.table(
      [{ label: label(lang, 'description'), width: 3.2 }, { label: label(lang, 'quantity'), width: 0.6 }, { label: label(lang, 'unitPrice'), width: 1.1 }, { label: label(lang, 'amount'), width: 1.1 }],
      items.map((i) => [i.description, String(i.quantity), money(i.unitPrice), money(Math.round(i.quantity * i.unitPrice * 100) / 100)]),
    );
    w.kv([
      [label(lang, 'subtotal'), money(subtotal)],
      [label(lang, 'discount'), Number(q.discount) ? `− ${money(Number(q.discount))}` : '—'],
      [label(lang, 'total'), money(total)],
    ]);
    if (q.notes) { w.section(label(lang, 'notes')); w.note(q.notes); }
    if (q.kind === 'QUOTE') w.note(label(lang, 'validity'));
    w.section(label(lang, 'clinicContact'));
    w.note([clinic.clinicName, clinic.clinicAddress, clinic.clinicPhone, clinic.clinicEmail].filter(Boolean).join(' · '));
  });
  return { pdf, fileName: `${q.number}_${q.client.reference}.pdf` };
}
