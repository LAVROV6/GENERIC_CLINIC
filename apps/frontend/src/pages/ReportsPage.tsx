import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { FileArchive, FileSpreadsheet, Upload, Download } from 'lucide-react';
import { CLIENT_STATUSES, LANGUAGES, type Language } from '@ivf/shared';
import { api, downloadFile } from '@/lib/api';
import type { ClientListItem, Paged } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useLocalName, useTreatmentTypes } from '@/hooks/useRefData';
import { LeadSourcesCard } from '@/features/FeaturePack';
import { Badge, Button, Card, Checkbox, Empty, Field, Input, PageHeader, Select, Spinner, cx, useNotify } from '@/components/ui';
import { CountrySelect } from '@/components/CountrySelect';

export function ReportsPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  if (!can('reports:export')) return <Empty>{t('errors.forbidden')}</Empty>;
  return (
    <>
      <PageHeader title={t('reports.title')} subtitle={t('reports.restrictedNote')} />
      <div className="grid gap-4 xl:grid-cols-2">
        <PdfSection />
        <ExcelSection />
      </div>
      {can('import:run') && <div className="mt-4"><ImportSection /></div>}
      <div className="mt-4"><LeadSourcesCard /></div>
    </>
  );
}

function PdfSection() {
  const { t, i18n } = useTranslation();
  const notify = useNotify();
  const [lang, setLang] = useState<Language>(i18n.language as Language);
  const [template, setTemplate] = useState('itinerary');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['clients', 'report-picker', q], queryFn: () => api.get<Paged<ClientListItem>>(`/clients?pageSize=20&q=${encodeURIComponent(q)}`) });
  const run = async (all: boolean) => {
    setBusy(all ? 'all' : 'sel');
    try { await downloadFile('POST', '/reports/pdf/bulk', { clientIds: all ? undefined : [...selected.keys()], all, language: lang, template }); }
    catch (e) { notify.error(e); } finally { setBusy(null); }
  };
  return (
    <Card title={t('reports.pdfTitle')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('reports.template')}><Select value={template} onChange={(e) => setTemplate(e.target.value)}>{(['itinerary', 'internal', 'appointments'] as const).map((x) => <option key={x} value={x}>{t(`reports.templates.${x}`)}</option>)}</Select></Field>
        <Field label={t('reports.language')}><Select value={lang} onChange={(e) => setLang(e.target.value as Language)}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
      </div>
      <p className="mt-4 text-sm text-slate-600">{t('reports.selectClients')}</p>
      <Input className="mt-2" placeholder={t('common.searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
        {data?.items.map((c) => (
          <li key={c.id} className="px-3 py-1.5">
            <Checkbox label={`${c.firstName} ${c.lastName} · ${c.reference}`} checked={selected.has(c.id)} onChange={(v) => {
              const n = new Map(selected); v ? n.set(c.id, c.reference) : n.delete(c.id); setSelected(n);
            }} />
          </li>
        ))}
      </ul>
      {selected.size > 0 && <div className="mt-2 flex flex-wrap gap-1">{[...selected.values()].map((r) => <Badge key={r} color="blue"><span className="ltr">{r}</span></Badge>)}</div>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" icon={<FileArchive className="h-4 w-4" />} disabled={!selected.size} loading={busy === 'sel'} onClick={() => run(false)}>{t('reports.selected')} ({selected.size})</Button>
        <Button icon={<FileArchive className="h-4 w-4" />} loading={busy === 'all'} onClick={() => run(true)}>{t('reports.allClients')}</Button>
      </div>
    </Card>
  );
}

function ExcelSection() {
  const { t, i18n } = useTranslation();
  const notify = useNotify();
  const name = useLocalName();
  const { data: types = [] } = useTreatmentTypes(false);
  const [lang, setLang] = useState<Language>(i18n.language as Language);
  const [scope, setScope] = useState('all');
  const [f, setF] = useState({ status: '', language: '', treatmentTypeId: '', countryId: '', from: '', to: '', archived: 'false' });
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const filters = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
      await downloadFile('POST', '/reports/excel', { filters, scope, language: lang });
    } catch (e) { notify.error(e); } finally { setBusy(false); }
  };
  return (
    <Card title={t('reports.excelTitle')}>
      <p className="mb-3 text-sm text-slate-600">{t('reports.excelHelp')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('reports.scope')}><Select value={scope} onChange={(e) => setScope(e.target.value)}>{(['all', 'pending_confirmations', 'confirmed_bookings'] as const).map((s) => <option key={s} value={s}>{t(`reports.scopes.${s}`)}</option>)}</Select></Field>
        <Field label={t('reports.language')}><Select value={lang} onChange={(e) => setLang(e.target.value as Language)}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
        <Field label={t('common.status')}><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} placeholder={t('common.all')}>{CLIENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.clientStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('client.fields.preferredLanguage')}><Select value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} placeholder={t('common.all')}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
        <Field label={t('client.fields.treatment')}><Select value={f.treatmentTypeId} onChange={(e) => setF({ ...f, treatmentTypeId: e.target.value })} placeholder={t('common.all')}>{types.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</Select></Field>
        <Field label={t('client.fields.country')}><CountrySelect value={f.countryId} onChange={(v) => setF({ ...f, countryId: v ?? '' })} /></Field>
        <Field label={`${t('client.fields.registeredAt')} — ${t('common.from')}`}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label={`${t('client.fields.registeredAt')} — ${t('common.to')}`}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Checkbox label={t('common.showArchived')} checked={f.archived === 'all'} onChange={(v) => setF({ ...f, archived: v ? 'all' : 'false' })} /></div>
      </div>
      <Button className="mt-4" variant="primary" icon={<FileSpreadsheet className="h-4 w-4" />} loading={busy} onClick={run}>{t('common.export')}</Button>
    </Card>
  );
}

interface PreviewRow { index: number; data: Record<string, unknown>; errors: { field: string; message: string }[]; duplicates: { id: string; reference: string; firstName: string; lastName: string; reasons: string[] }[]; inFileDuplicateOf: number | null }
interface Preview { jobId: string; headers: string[]; mapping: Record<string, string>; fields: string[]; rows: PreviewRow[]; summary: { total: number; valid: number; invalid: number; possibleDuplicates: number } }

function ImportSection() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [allowDup, setAllowDup] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: { index: number; reason: string }[] } | null>(null);

  const apply = (p: Preview) => {
    setPreview(p);
    setMapping(p.mapping);
    setSelected(new Set(p.rows.filter((r) => !r.errors.length && !r.duplicates.length && r.inFileDuplicateOf === null).map((r) => r.index)));
    setAllowDup(new Set());
  };
  const upload = async () => {
    if (!file) return;
    setBusy(true); setResult(null);
    const form = new FormData(); form.append('file', file);
    try { apply(await api.upload<Preview>('/imports/preview', form)); } catch (e) { notify.error(e); } finally { setBusy(false); }
  };
  const remap = async () => {
    if (!preview) return;
    setBusy(true);
    try { const r = await api.post<Omit<Preview, 'headers' | 'fields'>>(`/imports/${preview.jobId}/remap`, { mapping: Object.fromEntries(Object.entries(mapping).filter(([, v]) => v)) }); apply({ ...preview, ...r }); }
    catch (e) { notify.error(e); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!preview || !window.confirm(t('reports.confirmImport', { count: selected.size }))) return;
    setBusy(true);
    try {
      const r = await api.post<{ created: number; skipped: { index: number; reason: string }[] }>(`/imports/${preview.jobId}/commit`, { rows: [...selected], allowDuplicates: [...allowDup] });
      setResult(r); setPreview(null); setFile(null);
      refreshClientData(qc);
    } catch (e) { notify.error(e); } finally { setBusy(false); }
  };
  useEffect(() => { if (file) void upload(); }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card title={t('reports.importTitle')} actions={<Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => downloadFile('GET', '/imports/template').catch(notify.error)}>{t('reports.downloadTemplate')}</Button>}>
      <p className="mb-3 text-sm text-slate-600">{t('reports.importHelp')}</p>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-slate-300 px-4 py-3 text-sm hover:bg-slate-50">
        <Upload className="h-4 w-4" />{file?.name ?? t('reports.chooseFile')}
        <input type="file" accept=".xlsx" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {busy && <Spinner />}
      {result && (
        <div className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          {t('reports.imported', { count: result.created })} {result.skipped.length > 0 && t('reports.skipped', { count: result.skipped.length })}
        </div>
      )}
      {preview && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge color="green">{t('reports.rowsValid', { count: preview.summary.valid })}</Badge>
            <Badge color="red">{t('reports.rowsInvalid', { count: preview.summary.invalid })}</Badge>
            <Badge color="amber">{t('reports.rowsDuplicates', { count: preview.summary.possibleDuplicates })}</Badge>
          </div>
          <details className="rounded-md border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-medium">{t('reports.mapping')}</summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {preview.fields.map((fld) => (
                <Field key={fld} label={t(`client.fields.${fld === 'nationality' ? 'nationality' : fld === 'residenceCountry' ? 'residenceCountry' : fld}`)}>
                  <Select value={mapping[fld] ?? ''} onChange={(e) => setMapping({ ...mapping, [fld]: e.target.value })}>
                    <option value="">{t('reports.ignore')}</option>{preview.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
            <Button size="sm" className="mt-3" onClick={remap}>{t('reports.applyMapping')}</Button>
          </details>
          <div className="max-h-[28rem] overflow-auto rounded-md border border-slate-200">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead className="sticky top-0 bg-slate-50"><tr>
                <th className="th w-8" /><th className="th">{t('reports.row')}</th><th className="th">{t('common.name')}</th><th className="th">{t('client.fields.email')}</th>
                <th className="th">{t('client.fields.phone')}</th><th className="th">{t('reports.errors')}</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => {
                  const dup = r.duplicates.length > 0 || r.inFileDuplicateOf !== null;
                  return (
                    <tr key={r.index} className={cx(r.errors.length ? 'bg-red-50/60' : dup ? 'bg-amber-50/60' : '')}>
                      <td className="td"><input type="checkbox" disabled={r.errors.length > 0} checked={selected.has(r.index)} onChange={(e) => { const n = new Set(selected); e.target.checked ? n.add(r.index) : n.delete(r.index); setSelected(n); }} aria-label={`${t('reports.row')} ${r.index + 2}`} /></td>
                      <td className="td">{r.index + 2}</td>
                      <td className="td">{String(r.data.firstName ?? '')} {String(r.data.lastName ?? '')}</td>
                      <td className="td ltr">{String(r.data.email ?? '')}</td>
                      <td className="td ltr">{String(r.data.phone ?? '')}</td>
                      <td className="td">
                        {r.errors.map((e, i) => <div key={i} className="text-red-700">{t(`client.fields.${e.field}`, e.field)}: {t(`errors.${e.message}`, t('errors.invalid_type'))}</div>)}
                        {r.duplicates.map((d) => <div key={d.id} className="text-amber-800">{t('client.duplicateTitle')}: {d.firstName} {d.lastName} (<span className="ltr">{d.reference}</span>) — {d.reasons.map((x) => t(`client.duplicateReasons.${x}`)).join(', ')}</div>)}
                        {r.inFileDuplicateOf !== null && <div className="text-amber-800">{t('reports.inFileDuplicate', { row: r.inFileDuplicateOf + 2 })}</div>}
                        {dup && selected.has(r.index) && <Checkbox label={t('reports.allowDuplicate')} checked={allowDup.has(r.index)} onChange={(v) => { const n = new Set(allowDup); v ? n.add(r.index) : n.delete(r.index); setAllowDup(n); }} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Button variant="primary" disabled={!selected.size} loading={busy} onClick={commit}>{t('reports.importSelected')} ({selected.size})</Button>
        </div>
      )}
    </Card>
  );
}
