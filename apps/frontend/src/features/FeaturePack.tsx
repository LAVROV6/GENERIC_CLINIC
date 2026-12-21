/**
 * Screens for the feature pack: driver sheet, pathway checklists, partners, quotes & invoices,
 * calendar feed, two-factor authentication, integrations & reminders, lead sources and GDPR.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { CalendarDays, Copy, FileDown, Link2, Plus, ShieldCheck, Trash2, Unlink, UserX } from 'lucide-react';
import { LANGUAGES, QUOTE_STATUSES, quoteTotal, type Language, type PathwayChecklists } from '@ivf/shared';
import { api, downloadFile } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import type { ClientDetail, Quote, QuoteItem } from '@/lib/types';
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, Select, Spinner, StatusBadge, Textarea, errorMessage, useNotify } from '@/components/ui';
import { ClientPicker } from '@/components/ClientPicker';

const copyText = async (s: string) => { try { await navigator.clipboard.writeText(s); return true; } catch { return false; } };

// ── 1. Driver sheet ───────────────────────────────────────────────────
interface DriverRow { transferId: string | null; time: string | null; type: string; client: string; reference: string; phone: string; passengers: number; partner: string | null; flight: string; pickupLocation: string; destination: string; provider: string; notes: string }

function tomorrowInClinic() {
  const d = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Nicosia' }).format(d);
}

export function DriverSheetCard() {
  const { t, i18n } = useTranslation();
  const notify = useNotify();
  const [date, setDate] = useState(tomorrowInClinic());
  const lang = i18n.language as Language;
  const { data, isLoading } = useQuery({
    queryKey: ['driver-sheet', date, lang],
    queryFn: () => api.get<{ rows: DriverRow[]; missing: DriverRow[]; text: string }>(`/travel/driver-sheet?date=${date}&language=${lang}`),
  });
  const time = (s: string | null) => (s ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Nicosia', hour: '2-digit', minute: '2-digit' }).format(new Date(s)) : '—');
  return (
    <Card title={t('driver.title')} bodyClass="p-0" actions={
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto py-1 text-sm" aria-label={t('common.date')} />
        <Button size="sm" icon={<Copy className="h-4 w-4" />} disabled={!data} onClick={async () => { if (data && (await copyText(data.text))) notify.ok(t('driver.copied')); }}>{t('driver.copy')}</Button>
        <Button size="sm" icon={<FileDown className="h-4 w-4" />} onClick={() => downloadFile('GET', `/travel/driver-sheet.pdf?date=${date}&language=${lang}`).catch(notify.error)}>{t('driver.download')}</Button>
      </div>
    }>
      <p className="px-4 pt-3 text-xs text-slate-500">{t('driver.help')}</p>
      {isLoading || !data ? <Spinner /> : (
        <>
          {data.rows.length === 0 ? <Empty>{t('driver.none')}</Empty> : (
            <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100 text-sm">
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r, i) => (
                  <tr key={r.transferId ?? i}>
                    <td className="td ltr font-mono">{time(r.time)}</td>
                    <td className="td">{t(`enums.transferType.${r.type}`)}</td>
                    <td className="td"><div className="font-medium">{r.client}{r.partner && <span className="text-slate-500"> + {r.partner}</span>}</div><div className="ltr text-xs text-slate-500">{r.phone} · {r.passengers} {t('driver.pax')}</div></td>
                    <td className="td ltr">{r.flight || '—'}</td>
                    <td className="td">{[r.pickupLocation, r.destination].filter(Boolean).join(' → ') || '—'}</td>
                    <td className="td text-xs text-slate-500">{[r.provider, r.notes].filter(Boolean).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {data.missing.length > 0 && (
            <div className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm">
              <div className="mb-1 font-medium text-amber-800">{t('driver.missing')}</div>
              <ul className="space-y-0.5 text-amber-900">{data.missing.map((r, i) => <li key={i}><span className="ltr font-mono">{time(r.time)}</span> · {r.client} · <span className="ltr">{r.flight}</span></li>)}</ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

// ── 2. Pathway checklist ──────────────────────────────────────────────
export function ApplyChecklistButton({ client }: { client: ClientDetail }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post<{ created: number }>(`/clients/${client.id}/checklist`),
    onSuccess: (r) => { notify.ok(t('checklist.applied', { count: r.created })); refreshClientData(qc); },
    onError: notify.error,
  });
  if (!client.treatmentPathway) return null;
  return <Button size="sm" loading={m.isPending} onClick={() => m.mutate()}>{t('checklist.apply')}</Button>;
}

export function ChecklistEditor() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['checklists'], queryFn: () => api.get<PathwayChecklists>('/settings/system/checklists') });
  const [lists, setLists] = useState<PathwayChecklists | null>(null);
  useEffect(() => { if (data) setLists(data); }, [data]);
  const save = useMutation({ mutationFn: (b: PathwayChecklists) => api.put('/settings/system/checklists', b), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['checklists'] }); }, onError: notify.error });
  if (!lists) return <Spinner />;
  const setItem = (p: keyof PathwayChecklists, i: number, patch: Partial<PathwayChecklists['COORDINATED'][number]>) =>
    setLists({ ...lists, [p]: lists[p].map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">{t('checklist.help')}</p>
      {(['COORDINATED', 'IMMERSIVE'] as const).map((p) => (
        <Card key={p} title={t(`enums.pathway.${p}`)} bodyClass="p-0" actions={
          <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setLists({ ...lists, [p]: [...lists[p], { key: `item_${lists[p].length + 1}`, title: '', daysBefore: 7, priority: 'MEDIUM' }] })}>{t('checklist.addItem')}</Button>
        }>
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50"><tr><th className="th">{t('checklist.item')}</th><th className="th">{t('checklist.key')}</th><th className="th">{t('checklist.daysBefore')}</th><th className="th">{t('task.priority')}</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {lists[p].map((x, i) => (
                <tr key={i}>
                  <td className="td min-w-[16rem]"><Input value={x.title} onChange={(e) => setItem(p, i, { title: e.target.value })} /></td>
                  <td className="td"><Input className="ltr w-36 font-mono text-xs" value={x.key} onChange={(e) => setItem(p, i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} /></td>
                  <td className="td"><Input type="number" className="w-20" value={x.daysBefore ?? ''} onChange={(e) => setItem(p, i, { daysBefore: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                  <td className="td"><Select value={x.priority} onChange={(e) => setItem(p, i, { priority: e.target.value as 'MEDIUM' })}>{(['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const).map((v) => <option key={v} value={v}>{t(`enums.taskPriority.${v}`)}</option>)}</Select></td>
                  <td className="td text-end"><Button size="sm" variant="ghost" aria-label={t('common.delete')} icon={<Trash2 className="h-4 w-4" />} onClick={() => setLists({ ...lists, [p]: lists[p].filter((_, j) => j !== i) })} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
      ))}
      <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(lists)}>{t('common.save')}</Button>
    </div>
  );
}

// ── 3. Linked partner ─────────────────────────────────────────────────
export function PartnerCard({ client }: { client: ClientDetail }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const refresh = () => refreshClientData(qc);
  const link = useMutation({ mutationFn: (partnerId: string) => api.post(`/clients/${client.id}/partner`, { partnerId }), onSuccess: () => { notify.ok(); setPicking(false); refresh(); }, onError: notify.error });
  const unlink = useMutation({ mutationFn: () => api.del(`/clients/${client.id}/partner`), onSuccess: () => { notify.ok(); refresh(); }, onError: notify.error });
  const copy = useMutation({
    mutationFn: () => api.post<{ flights: number; accommodation: number; transfers: number }>(`/clients/${client.id}/partner/copy-travel`, { flights: true, accommodation: true, transfers: true }),
    onSuccess: (r) => { notify.ok(t('partner.copied', r)); refresh(); },
    onError: notify.error,
  });
  const p = client.partner;
  const canWrite = can('clients:write') && !client.anonymisedAt;
  return (
    <Card title={t('partner.title')} actions={canWrite && !p && <Button size="sm" icon={<Link2 className="h-4 w-4" />} onClick={() => { setPick(null); setPicking(true); }}>{t('partner.link')}</Button>}>
      {!p ? <p className="text-sm text-slate-500">{t('partner.none')}</p> : (
        <div className="space-y-2">
          <Link to={`/clients/${p.id}`} className="block font-medium text-brand-700 hover:underline">{p.firstName} {p.lastName} <span className="ltr font-mono text-xs text-slate-500">{p.reference}</span></Link>
          <div className="flex flex-wrap gap-2">
            {can('travel:write') && <Button size="sm" loading={copy.isPending} onClick={() => copy.mutate()}>{t('partner.copyTravel')}</Button>}
            {canWrite && <Button size="sm" variant="ghost" icon={<Unlink className="h-4 w-4" />} loading={unlink.isPending} onClick={() => unlink.mutate()}>{t('partner.unlink')}</Button>}
          </div>
        </div>
      )}
      {picking && (
        <Modal open onClose={() => setPicking(false)} title={t('partner.link')} footer={<><Button onClick={() => setPicking(false)}>{t('common.cancel')}</Button><Button variant="primary" disabled={!pick} loading={link.isPending} onClick={() => pick && link.mutate(pick)}>{t('common.save')}</Button></>}>
          <ClientPicker value={pick} onChange={(v) => setPick(v)} />
        </Modal>
      )}
    </Card>
  );
}

// ── 4. Quotes & invoices ──────────────────────────────────────────────
const statusColor: Record<string, 'gray' | 'blue' | 'green' | 'red' | 'amber'> = { DRAFT: 'gray', SENT: 'blue', ACCEPTED: 'amber', PAID: 'green', CANCELLED: 'red' };

export function QuotesCard({ client }: { client: ClientDetail }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [edit, setEdit] = useState<Partial<Quote> | null>(null);
  const base = `/clients/${client.id}/quotes`;
  const refresh = () => refreshClientData(qc);
  const toInvoice = useMutation({ mutationFn: (id: string) => api.post(`${base}/${id}/invoice`), onSuccess: () => { notify.ok(); refresh(); }, onError: notify.error });
  const write = can('payments:write') && !client.anonymisedAt;
  const fresh = (kind: 'QUOTE' | 'INVOICE'): Partial<Quote> => ({ kind, status: 'DRAFT', currency: 'EUR', language: client.preferredLanguage, items: [{ description: '', quantity: 1, unitPrice: 0 }], discount: '0' });
  return (
    <Card title={t('quote.title')} bodyClass="p-0" actions={write && <>
      <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit(fresh('QUOTE'))}>{t('quote.newQuote')}</Button>
      <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit(fresh('INVOICE'))}>{t('quote.newInvoice')}</Button>
    </>}>
      <p className="px-4 pt-3 text-xs text-slate-500">{t('quote.note')}</p>
      {!client.quotes?.length ? <Empty>{t('quote.none')}</Empty> : (
        <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50"><tr><th className="th">{t('quote.number')}</th><th className="th">{t('quote.kind')}</th><th className="th">{t('quote.issueDate')}</th><th className="th">{t('quote.total')}</th><th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {client.quotes.map((q) => (
              <tr key={q.id}>
                <td className="td ltr font-mono">{q.number}</td>
                <td className="td">{t(`enums.quoteKind.${q.kind}`)}</td>
                <td className="td">{fmtDate(q.issueDate)}</td>
                <td className="td font-medium">{fmtMoney(q.total, q.currency)}</td>
                <td className="td"><Badge color={statusColor[q.status]}>{t(`enums.quoteStatus.${q.status}`)}</Badge></td>
                <td className="td whitespace-nowrap text-end">
                  <Button size="sm" variant="ghost" icon={<FileDown className="h-4 w-4" />} onClick={() => downloadFile('GET', `${base}/${q.id}/pdf`).catch(notify.error)}>PDF</Button>
                  {write && q.kind === 'QUOTE' && q.status !== 'CANCELLED' && q.status !== 'ACCEPTED' && <Button size="sm" variant="ghost" loading={toInvoice.isPending} onClick={() => toInvoice.mutate(q.id)}>{t('quote.toInvoice')}</Button>}
                  {write && <Button size="sm" variant="ghost" onClick={() => setEdit(q)}>{t('common.edit')}</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {edit && <QuoteModal clientId={client.id} record={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function QuoteModal({ clientId, record, onClose }: { clientId: string; record: Partial<Quote>; onClose: () => void }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const [items, setItems] = useState<QuoteItem[]>((record.items ?? []).map((i) => ({ ...i })));
  const [discount, setDiscount] = useState(String(Number(record.discount ?? 0)));
  const [status, setStatus] = useState(record.status ?? 'DRAFT');
  const [currency, setCurrency] = useState(record.currency ?? 'EUR');
  const [language, setLanguage] = useState(record.language ?? 'fr');
  const [dueDate, setDueDate] = useState(record.dueDate?.slice(0, 10) ?? '');
  const [notes, setNotes] = useState(record.notes ?? '');
  const totals = quoteTotal(items.map((i) => ({ quantity: Number(i.quantity) || 0, unitPrice: Number(i.unitPrice) || 0 })), Number(discount) || 0);
  const save = useMutation({
    mutationFn: () => {
      const body = { kind: record.kind, status, currency, language, items, discount: Number(discount) || 0, dueDate: dueDate || null, notes: notes || null };
      return record.id ? api.patch(`/clients/${clientId}/quotes/${record.id}`, body) : api.post(`/clients/${clientId}/quotes`, body);
    },
    onSuccess: () => { notify.ok(); refreshClientData(qc); onClose(); },
    onError: notify.error,
  });
  const setItem = (i: number, p: Partial<QuoteItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Modal open wide onClose={onClose} title={record.number ?? t(record.kind === 'INVOICE' ? 'quote.newInvoice' : 'quote.newQuote')}
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t('common.status')}><Select value={status} onChange={(e) => setStatus(e.target.value)}>{QUOTE_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.quoteStatus.${s}`)}</option>)}</Select></Field>
          <Field label={t('payment.currency')}><Input className="ltr uppercase" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></Field>
          <Field label={t('quote.language')}><Select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
          <Field label={t('quote.dueDate')}><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        </div>
        <div>
          <div className="label">{t('quote.items')}</div>
          <div className="space-y-2">
            {items.map((x, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <Input className="col-span-12 sm:col-span-7" placeholder={t('quote.description')} aria-label={t('quote.description')} value={x.description} onChange={(e) => setItem(i, { description: e.target.value })} />
                <Input className="col-span-3 sm:col-span-1" type="number" min={0} step="any" aria-label={t('quote.quantity')} value={x.quantity} onChange={(e) => setItem(i, { quantity: Number(e.target.value) })} />
                <Input className="col-span-6 sm:col-span-3" type="number" min={0} step="0.01" aria-label={t('quote.unitPrice')} placeholder={t('quote.unitPrice')} value={x.unitPrice} onChange={(e) => setItem(i, { unitPrice: Number(e.target.value) })} />
                <Button className="col-span-3 sm:col-span-1" variant="ghost" aria-label={t('common.delete')} disabled={items.length === 1} icon={<Trash2 className="h-4 w-4" />} onClick={() => setItems(items.filter((_, j) => j !== i))} />
              </div>
            ))}
          </div>
          <Button size="sm" className="mt-2" icon={<Plus className="h-4 w-4" />} onClick={() => setItems([...items, { description: '', quantity: 1, unitPrice: 0 }])}>{t('quote.addLine')}</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('quote.discount')}><Input type="number" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <div className="text-sm sm:col-span-2 sm:pt-6">
            <div>{t('quote.subtotal')} : <span className="font-medium">{fmtMoney(totals.subtotal, currency)}</span></div>
            <div className="text-base">{t('quote.total')} : <span className="font-semibold">{fmtMoney(totals.total, currency)}</span></div>
          </div>
        </div>
        <Field label={t('common.notes')}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

// ── 5. Lead sources ───────────────────────────────────────────────────
export function LeadSourcesCard() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['lead-sources'], queryFn: () => api.get<{ total: number; converted: number; rate: number; rows: { source: string; total: number; converted: number; cancelled: number }[] }>('/dashboard/sources') });
  return (
    <Card title={t('leads.title')} bodyClass="p-0">
      {!data ? <Spinner /> : data.rows.length === 0 ? <Empty>{t('common.none')}</Empty> : (
        <table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50"><tr><th className="th">{t('leads.source')}</th><th className="th">{t('leads.total')}</th><th className="th">{t('leads.converted')}</th><th className="th">{t('leads.cancelled')}</th><th className="th">{t('leads.rate')}</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {data.rows.map((r) => (
              <tr key={r.source}><td className="td font-medium">{r.source}</td><td className="td">{r.total}</td><td className="td">{r.converted}</td><td className="td">{r.cancelled}</td><td className="td">{r.total ? Math.round((r.converted / r.total) * 100) : 0} %</td></tr>
            ))}
            <tr className="bg-slate-50 font-medium"><td className="td">{t('common.total')}</td><td className="td">{data.total}</td><td className="td">{data.converted}</td><td className="td" /><td className="td">{data.rate} %</td></tr>
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ── 6. Calendar feed ──────────────────────────────────────────────────
export function CalendarCard() {
  const { t } = useTranslation();
  const { me, refresh } = useAuth();
  const notify = useNotify();
  const [url, setUrl] = useState<string | null>(null);
  const create = useMutation({ mutationFn: () => api.post<{ path: string }>('/auth/calendar-token'), onSuccess: (r) => { setUrl(`${window.location.origin}${r.path}`); refresh(); }, onError: notify.error });
  const revoke = useMutation({ mutationFn: () => api.del('/auth/calendar-token'), onSuccess: () => { setUrl(null); notify.ok(); refresh(); }, onError: notify.error });
  return (
    <Card title={<span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{t('calendar.title')}</span>}>
      <p className="mb-3 text-sm text-slate-600">{t('calendar.help')}</p>
      {url && (
        <div className="mb-3 space-y-1">
          <div className="flex gap-2"><Input readOnly className="ltr font-mono text-xs" value={url} onFocus={(e) => e.target.select()} /><Button size="sm" icon={<Copy className="h-4 w-4" />} onClick={async () => { if (await copyText(url)) notify.ok(t('driver.copied')); }}>{t('calendar.copy')}</Button></div>
          <p className="text-xs text-amber-700">{t('calendar.shownOnce')}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {me?.hasCalendarFeed && <Badge color="green">{t('calendar.active')}</Badge>}
        <Button size="sm" variant={me?.hasCalendarFeed ? 'secondary' : 'primary'} loading={create.isPending} onClick={() => create.mutate()}>{me?.hasCalendarFeed ? t('calendar.rotate') : t('calendar.create')}</Button>
        {me?.hasCalendarFeed && <Button size="sm" variant="ghost" loading={revoke.isPending} onClick={() => revoke.mutate()}>{t('calendar.revoke')}</Button>}
      </div>
    </Card>
  );
}

// ── 7. Two-factor authentication ──────────────────────────────────────
export function MfaCard() {
  const { t } = useTranslation();
  const { me, refresh } = useAuth();
  const notify = useNotify();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const start = useMutation({
    mutationFn: () => api.post<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup'),
    onSuccess: async (r) => { setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1, width: 200 }) }); setCode(''); },
    onError: notify.error,
  });
  const enable = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/mfa/enable', { code }),
    onSuccess: (r) => { setCodes(r.recoveryCodes); setSetup(null); setCode(''); refresh(); },
    onError: notify.error,
  });
  const disable = useMutation({
    mutationFn: () => api.post('/auth/mfa/disable', { code }),
    onSuccess: () => { setDisabling(false); setCode(''); notify.ok(); refresh(); },
    onError: notify.error,
  });
  return (
    <Card title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" />{t('mfa.title')}</span>}>
      <div className="mb-3"><Badge color={me?.mfaEnabled ? 'green' : 'gray'}>{me?.mfaEnabled ? t('mfa.enabled') : t('mfa.disabled')}</Badge></div>
      {codes && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="mb-1 text-sm font-medium">{t('mfa.recovery')}</div>
          <p className="mb-2 text-xs text-amber-800">{t('mfa.recoveryHelp')}</p>
          <div className="ltr grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</div>
          <Button size="sm" className="mt-2" icon={<Copy className="h-4 w-4" />} onClick={() => copyText(codes.join('\n'))}>{t('calendar.copy')}</Button>
        </div>
      )}
      {!me?.mfaEnabled && !setup && <Button variant="primary" loading={start.isPending} onClick={() => start.mutate()}>{t('mfa.setup')}</Button>}
      {setup && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
          <p className="text-sm text-slate-600">{t('mfa.scan')}</p>
          <img src={setup.qr} alt="QR" className="h-48 w-48 rounded border border-slate-200" />
          <div className="text-xs text-slate-500">{t('mfa.secretManual')} : <span className="ltr select-all font-mono">{setup.secret}</span></div>
          <Field label={t('mfa.code')}><Input className="ltr w-40 font-mono tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
          <Button type="submit" variant="primary" loading={enable.isPending} disabled={code.length !== 6}>{t('mfa.enable')}</Button>
        </form>
      )}
      {me?.mfaEnabled && (disabling ? (
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); disable.mutate(); }}>
          <Field label={t('mfa.code')}><Input className="ltr w-40 font-mono" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} /></Field>
          <Button type="submit" variant="danger" loading={disable.isPending}>{t('mfa.disable')}</Button>
        </form>
      ) : <Button variant="ghost" onClick={() => { setCode(''); setDisabling(true); }}>{t('mfa.disable')}</Button>)}
    </Card>
  );
}

/** Shown instead of the app when the administrator requires 2FA and this user hasn't set it up. */
export function MfaRequiredScreen() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-lg space-y-4 py-10">
      <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">{t('mfa.required')}</p>
      <MfaCard />
    </div>
  );
}

// ── 8. Settings: security, integrations & reminders, GDPR retention ───
export function SecuritySettings() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const { data } = useQuery({ queryKey: ['security'], queryFn: () => api.get<{ requireMfa: boolean }>('/settings/system/security') });
  const save = useMutation({ mutationFn: (requireMfa: boolean) => api.put('/settings/system/security', { requireMfa }), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['security'] }); refresh(); }, onError: notify.error });
  return (
    <Card title={t('mfa.security')}>
      {!data ? <Spinner /> : <Checkbox label={t('mfa.requireAll')} checked={data.requireMfa} onChange={(v) => save.mutate(v)} />}
      <p className="mt-2 text-xs text-slate-500">{t('mfa.requireHelp')}</p>
    </Card>
  );
}

interface Integrations { email: boolean; whatsapp: boolean; whatsappInbound: boolean; enquiryWebhook: boolean; scheduler: boolean; appUrl: string | null }
interface Reminders { digestHour: number; flightReminderHours: number; flightReminderTemplateKey: string; whatsappTemplateName: string }
interface NotificationLogRow { id: string; channel: string; recipient: string | null; status: string; error: string | null; dedupeKey: string; createdAt: string }

export function IntegrationsSettings() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { me } = useAuth();
  const { data: st } = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<Integrations>('/settings/integrations') });
  const { data: rem } = useQuery({ queryKey: ['reminders'], queryFn: () => api.get<Reminders>('/settings/system/reminders') });
  const { data: log } = useQuery({ queryKey: ['notification-log'], queryFn: () => api.get<NotificationLogRow[]>('/settings/notification-log') });
  const [r, setR] = useState<Reminders | null>(null);
  useEffect(() => { if (rem) setR(rem); }, [rem]);
  const saveR = useMutation({ mutationFn: (b: Reminders) => api.put('/settings/system/reminders', b), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['reminders'] }); }, onError: notify.error });
  const test = useMutation({ mutationFn: () => api.post('/settings/integrations/test-email'), onSuccess: () => notify.ok(t('integrations.testSent', { to: me?.email })), onError: notify.error });
  const run = useMutation({ mutationFn: () => api.post('/settings/notifications/run'), onSuccess: () => { notify.ok(t('integrations.ran')); qc.invalidateQueries({ queryKey: ['notification-log'] }); }, onError: notify.error });
  const origin = st?.appUrl ?? window.location.origin;
  const flag = (on?: boolean) => <Badge color={on ? 'green' : 'gray'}>{on ? t('integrations.on') : t('integrations.off')}</Badge>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('integrations.title')}>
        {!st ? <Spinner /> : (
          <div className="space-y-2 text-sm">
            {(['email', 'whatsapp', 'whatsappInbound', 'enquiryWebhook', 'scheduler'] as const).map((k) => <div key={k} className="flex items-center justify-between"><span>{t(`integrations.${k === 'enquiryWebhook' ? 'webhook' : k}`)}</span>{flag(st[k])}</div>)}
            <p className="pt-2 text-xs text-slate-500">{t('integrations.envHelp')}</p>
            <Field label={t('integrations.webhookUrl')}><Input readOnly className="ltr font-mono text-xs" value={`${origin}/api/public/enquiries`} onFocus={(e) => e.target.select()} /></Field>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" disabled={!st.email} loading={test.isPending} onClick={() => test.mutate()}>{t('integrations.testEmail')}</Button>
              <Button size="sm" loading={run.isPending} onClick={() => run.mutate()}>{t('integrations.runNow')}</Button>
            </div>
          </div>
        )}
      </Card>
      <Card title={t('integrations.reminders')}>
        {!r ? <Spinner /> : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveR.mutate(r); }}>
            <Field label={t('integrations.digestHour')}><Input type="number" min={0} max={23} value={r.digestHour} onChange={(e) => setR({ ...r, digestHour: Number(e.target.value) })} /></Field>
            <Field label={t('integrations.flightHours')}><Input type="number" min={6} max={168} value={r.flightReminderHours} onChange={(e) => setR({ ...r, flightReminderHours: Number(e.target.value) })} /></Field>
            <Field label={t('integrations.templateKey')}><Input className="ltr" value={r.flightReminderTemplateKey} onChange={(e) => setR({ ...r, flightReminderTemplateKey: e.target.value })} /></Field>
            <Field label={t('integrations.waTemplate')} hint={t('integrations.waTemplateHelp', { interpolation: { escapeValue: false }, 1: '{{1}}', 2: '{{2}}', 3: '{{3}}' })}><Input className="ltr" value={r.whatsappTemplateName} onChange={(e) => setR({ ...r, whatsappTemplateName: e.target.value })} /></Field>
            <Button type="submit" variant="primary" loading={saveR.isPending}>{t('common.save')}</Button>
          </form>
        )}
      </Card>
      <Card title={t('integrations.log')} bodyClass="p-0" className="lg:col-span-2">
        {!log?.length ? <Empty>{t('common.none')}</Empty> : (
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100 text-sm">
            <thead className="bg-slate-50"><tr><th className="th">{t('common.date')}</th><th className="th">{t('integrations.channel')}</th><th className="th">{t('integrations.recipient')}</th><th className="th">{t('common.status')}</th><th className="th">{t('common.type')}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{log.map((l) => (
              <tr key={l.id}><td className="td">{fmtDateTime(l.createdAt)}</td><td className="td">{l.channel}</td><td className="td ltr">{l.recipient ?? '—'}</td><td className="td"><Badge color={l.status === 'sent' ? 'green' : l.status === 'failed' ? 'red' : l.status === 'task_created' ? 'amber' : 'gray'}>{l.status}</Badge>{l.error && <div className="text-xs text-red-600">{l.error}</div>}</td><td className="td ltr font-mono text-xs">{l.dedupeKey.split(':')[0]}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}

export function RetentionSettings() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['retention'], queryFn: () => api.get<{ retentionYears: number; items: { id: string; reference: string; firstName: string; lastName: string; status: string; updatedAt: string }[] }>('/gdpr/retention') });
  const [years, setYears] = useState('');
  useEffect(() => { if (data) setYears(String(data.retentionYears)); }, [data]);
  const save = useMutation({ mutationFn: () => api.put('/gdpr/retention', { retentionYears: Number(years) }), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['retention'] }); }, onError: notify.error });
  return (
    <Card title={t('gdpr.title')} bodyClass="p-0">
      <form className="flex items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label={t('gdpr.retention')}><Input type="number" min={1} max={30} className="w-28" value={years} onChange={(e) => setYears(e.target.value)} /></Field>
        <Button type="submit" variant="primary" loading={save.isPending}>{t('common.save')}</Button>
      </form>
      <div className="border-t border-slate-100 px-4 py-2 text-sm font-medium">{t('gdpr.candidates')}</div>
      {!data ? <Spinner /> : data.items.length === 0 ? <Empty>{t('gdpr.none')}</Empty> : (
        <ul className="divide-y divide-slate-100">{data.items.map((c) => (
          <li key={c.id} className="flex items-center justify-between px-4 py-2 text-sm">
            <Link to={`/clients/${c.id}`} className="text-brand-700 hover:underline">{c.firstName} {c.lastName} <span className="ltr font-mono text-xs text-slate-500">{c.reference}</span></Link>
            <span className="flex items-center gap-2"><StatusBadge group="clientStatus" value={c.status} /><span className="text-xs text-slate-500">{fmtDate(c.updatedAt)}</span></span>
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

// ── 9. GDPR actions on a client ───────────────────────────────────────
export function GdprActions({ client }: { client: ClientDetail }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ref, setRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const anon = useMutation({
    mutationFn: () => api.post(`/gdpr/clients/${client.id}/anonymise`, { confirmReference: ref }),
    onSuccess: () => { setOpen(false); notify.ok(); ['client', 'clients', 'dashboard', 'retention'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); },
    onError: (e) => setError(errorMessage(e, t)),
  });
  return (
    <>
      {!client.anonymisedAt && <Button size="sm" icon={<FileDown className="h-4 w-4" />} onClick={() => downloadFile('GET', `/gdpr/clients/${client.id}/export`).catch(notify.error)}>{t('gdpr.export')}</Button>}
      {!client.anonymisedAt && <Button size="sm" variant="danger" icon={<UserX className="h-4 w-4" />} onClick={() => { setRef(''); setError(null); setOpen(true); }}>{t('gdpr.anonymise')}</Button>}
      {open && (
        <Modal open onClose={() => setOpen(false)} title={t('gdpr.anonymiseTitle')}
          footer={<><Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button><Button variant="danger" disabled={ref.trim() !== client.reference} loading={anon.isPending} onClick={() => anon.mutate()}>{t('gdpr.anonymise')}</Button></>}>
          <div className="space-y-3">
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{t('gdpr.anonymiseWarn')}</p>
            <Field label={t('gdpr.typeRef', { ref: client.reference })}><Input className="ltr font-mono" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
            {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
