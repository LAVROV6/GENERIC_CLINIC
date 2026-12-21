import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, FileText, IdCard, RefreshCw, ScanLine, ShieldCheck, Stethoscope, Trash2, UploadCloud, UserPlus, Users } from 'lucide-react';
import {
  DOCUMENT_CATEGORIES, GENDERS, LANGUAGES, SCAN_CLIENT_FIELDS, SCAN_PASSPORT_FIELDS,
  type FieldConfidence, type Language, type ScanClientField, type ScanKind, type ScanPassportField,
} from '@ivf/shared';
import { api, ApiError } from '@/lib/api';
import { refreshClientData } from '@/lib/refresh';
import { fmtDateTime, fmtDay, fmtSize } from '@/lib/format';
import type { ClientDetail, Country, ScanDetail, ScanRow } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useCountries, useLocalName } from '@/hooks/useRefData';
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, Select, Spinner, StatusBadge, cx, fieldErrors, useNotify } from '@/components/ui';
import { ClientPicker } from '@/components/ClientPicker';
import { CountrySelect } from '@/components/CountrySelect';

// ── Helpers ───────────────────────────────────────────────────────────
/** Loads a protected file (scan preview) as a blob URL — the file never gets a public URL. */
function useBlobUrl(url: string | null) {
  const [blob, setBlob] = useState<{ url: string; type: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    let revoked = false;
    let objectUrl = '';
    setFailed(false);
    fetch(`/api${url}`, { credentials: 'same-origin', headers: { 'X-Requested-With': 'ivf-app' } })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const b = await r.blob();
        if (revoked) return;
        objectUrl = URL.createObjectURL(b);
        setBlob({ url: objectUrl, type: b.type });
      })
      .catch(() => setFailed(true));
    return () => { revoked = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url]);
  return { blob, failed };
}

function ScanPreview({ scanId }: { scanId: string }) {
  const { t } = useTranslation();
  const { blob, failed } = useBlobUrl(`/scans/${scanId}/file`);
  if (failed) return <Empty>{t('errors.generic')}</Empty>;
  if (!blob) return <Spinner />;
  return blob.type === 'application/pdf'
    ? <iframe title={t('scan.preview')} src={blob.url} className="h-[70vh] w-full rounded-xl border border-slate-200 bg-slate-50" />
    : <img src={blob.url} alt={t('scan.preview')} className="max-h-[70vh] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain" />;
}

const CONF_TONE: Record<FieldConfidence, string> = { high: 'bg-emerald-500', medium: 'bg-amber-400', low: 'bg-red-500' };
function Confidence({ c, source }: { c?: FieldConfidence; source?: string }) {
  const { t } = useTranslation();
  if (!c) return <span className="inline-block h-2 w-2" />;
  return <span title={`${t(`scan.confidence.${c}`)}${source ? ` — « ${source} »` : ''}`} className={cx('inline-block h-2 w-2 shrink-0 rounded-full', CONF_TONE[c])} aria-label={t(`scan.confidence.${c}`)} />;
}

const KIND_ICON: Record<ScanKind, typeof FileText> = { PATIENT_FORM: FileText, PASSPORT: IdCard, MEDICAL: Stethoscope };

// ── Upload ────────────────────────────────────────────────────────────
export function ScanUploader({ clientId, defaultKind = 'PATIENT_FORM', onUploaded, compact }: { clientId?: string; defaultKind?: ScanKind; onUploaded?: (scans: ScanRow[]) => void; compact?: boolean }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const notify = useNotify();
  const qc = useQueryClient();
  const [kind, setKind] = useState<ScanKind>(defaultKind);
  const [confidential, setConfidential] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function send(files: FileList | File[] | null) {
    if (!files || !files.length) return;
    setBusy(true);
    const done: ScanRow[] = [];
    for (const file of Array.from(files)) {
      const form = new FormData();
      form.append('kind', kind);
      if (clientId) form.append('clientId', clientId);
      form.append('isConfidential', String(confidential));
      form.append('file', file);
      try { done.push(await api.upload<ScanRow>('/scans', form)); } catch (e) { notify.error(e); }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    qc.invalidateQueries({ queryKey: ['scans'] });
    if (done.length) onUploaded?.(done);
  }

  return (
    <div className="space-y-4">
      <div className={cx('grid gap-2', compact ? 'grid-cols-3' : 'sm:grid-cols-3')} role="radiogroup" aria-label={t('scan.kindLabel')}>
        {(['PATIENT_FORM', 'PASSPORT', 'MEDICAL'] as ScanKind[]).map((k) => {
          const Icon = KIND_ICON[k];
          return (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cx('flex items-start gap-3 rounded-2xl border p-3 text-start transition', kind === k ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600/20' : 'border-slate-200 hover:border-brand-300')}>
              <Icon className={cx('mt-0.5 h-5 w-5 shrink-0', kind === k ? 'text-brand-700' : 'text-slate-400')} />
              <span>
                <span className="block text-sm font-semibold text-brand-800">{t(`enums.scanKind.${k}`)}</span>
                {!compact && <span className="block text-xs text-slate-500">{t(`scan.kindHelp.${k}`)}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void send(e.dataTransfer.files); }}
        className={cx('flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition', drag ? 'border-brand-600 bg-brand-50' : 'border-slate-300 hover:border-brand-400 hover:bg-slate-50')}>
        {busy ? <Spinner /> : <UploadCloud className="h-8 w-8 text-brand-600" />}
        <span className="text-sm font-semibold text-brand-800">{busy ? t('scan.uploading') : t('scan.drop')}</span>
        <span className="text-xs text-slate-500">{t('scan.dropHint', { mb: 15 })}</span>
        <input ref={input} type="file" multiple disabled={busy} className="sr-only" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          onChange={(e) => void send(e.target.files)} />
      </label>
      {can('documents:confidential') && kind === 'MEDICAL' && <Checkbox label={t('document.confidential')} checked={confidential} onChange={setConfidential} />}
    </div>
  );
}

// ── Pending scans list ────────────────────────────────────────────────
export function ScanList({ clientId, onOpen, emptyText }: { clientId?: string; onOpen: (id: string) => void; emptyText?: string }) {
  const { t } = useTranslation();
  const { data = [], isLoading } = useQuery({
    queryKey: ['scans', clientId ?? 'all'],
    queryFn: () => api.get<ScanRow[]>(`/scans?clientId=${clientId ?? ''}`),
    // Extraction runs in the background: poll while something is still being read.
    refetchInterval: (q) => ((q.state.data as ScanRow[] | undefined)?.some((s) => s.status === 'PROCESSING') ? 2500 : false),
  });
  if (isLoading) return <Spinner />;
  if (!data.length) return emptyText ? <Empty>{emptyText}</Empty> : null;
  return (
    <ul className="divide-y divide-slate-100">
      {data.map((s) => {
        const Icon = KIND_ICON[s.kind];
        return (
          <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <Icon className="h-5 w-5 shrink-0 text-slate-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium"><span className="ltr">{s.originalName}</span></div>
              <div className="text-xs text-slate-500">
                {t(`enums.scanKind.${s.kind}`)} · {fmtSize(s.sizeBytes)} · {fmtDateTime(s.createdAt)}{s.createdBy && ` · ${s.createdBy.name}`}
                {s.client && <> · <span className="ltr">{s.client.reference}</span> {s.client.firstName} {s.client.lastName}</>}
              </div>
            </div>
            <StatusBadge group="scanStatus" value={s.status} />
            <Button size="sm" variant={s.status === 'READY' ? 'primary' : 'ghost'} disabled={s.status === 'PROCESSING'} onClick={() => onOpen(s.id)}>
              {s.status === 'PROCESSING' ? t('scan.reading') : t('scan.review')}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

// ── Review ────────────────────────────────────────────────────────────
type Row = { on: boolean; value: string; confidence?: FieldConfidence; source?: string };
const COUNTRY_FIELDS = new Set(['nationality', 'residenceCountry', 'issuingCountry']);
const API_KEY: Partial<Record<ScanClientField, string>> = { nationality: 'nationalityId', residenceCountry: 'residenceCountryId' };
const empty = (): Row => ({ on: false, value: '' });

function languageFor(country?: Country): Language {
  if (!country) return 'fr';
  if (country.iso2 === 'TR' || country.iso2 === 'CY') return 'tr';
  return (['fr', 'ar', 'en'] as const).find((l) => l === country.languageGroup) ?? 'fr';
}

export function ScanReviewModal({ scanId, onClose, onApplied }: { scanId: string; onClose: () => void; onApplied?: (clientId: string) => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const notify = useNotify();
  const name = useLocalName();
  const { data: countries = [] } = useCountries();
  const { data: scan } = useQuery({
    queryKey: ['scans', 'detail', scanId],
    queryFn: () => api.get<ScanDetail>(`/scans/${scanId}`),
    refetchInterval: (q) => ((q.state.data as ScanDetail | undefined)?.status === 'PROCESSING' ? 2000 : false),
  });

  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [targetId, setTargetId] = useState<string | null>(null);
  const [client, setClient] = useState<Record<ScanClientField, Row>>(() => Object.fromEntries(SCAN_CLIENT_FIELDS.map((k) => [k, empty()])) as Record<ScanClientField, Row>);
  const [passport, setPassport] = useState<Record<ScanPassportField, Row>>(() => Object.fromEntries(SCAN_PASSPORT_FIELDS.map((k) => [k, empty()])) as Record<ScanPassportField, Row>);
  const [savePassport, setSavePassport] = useState(false);
  const [language, setLanguage] = useState<Language>('fr');
  const [category, setCategory] = useState('OTHER');
  const [notes, setNotes] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [dups, setDups] = useState<ScanDetail['matches'] | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const initFor = useRef<string | null>(null);

  const byIso = useMemo(() => new Map(countries.map((c) => [c.iso2, c])), [countries]);
  const toId = (iso2: string) => byIso.get(iso2)?.id ?? '';

  // Fill the form once, when the extracted details arrive.
  useEffect(() => {
    if (!scan || scan.status === 'PROCESSING' || !countries.length || initFor.current === `${scan.id}:${scan.status}`) return;
    initFor.current = `${scan.id}:${scan.status}`;
    const r = scan.result;
    const conv = (k: string, v: string) => (COUNTRY_FIELDS.has(k) ? toId(v) : v);
    setClient(Object.fromEntries(SCAN_CLIENT_FIELDS.map((k) => {
      const f = r?.client[k];
      const value = f ? conv(k, f.value) : '';
      return [k, { on: Boolean(value), value, confidence: f?.confidence, source: f?.source }];
    })) as Record<ScanClientField, Row>);
    setPassport(Object.fromEntries(SCAN_PASSPORT_FIELDS.map((k) => {
      const f = r?.passport?.[k];
      const value = f ? conv(k, f.value) : '';
      return [k, { on: Boolean(value), value, confidence: f?.confidence, source: f?.source }];
    })) as Record<ScanPassportField, Row>);
    setSavePassport(Boolean(r?.passport?.passportNumber));
    setCategory(r?.document.suggestedCategory ?? (scan.kind === 'PASSPORT' ? 'PASSPORT' : scan.kind === 'PATIENT_FORM' ? 'PATIENT_FORM' : 'MEDICAL_REPORT'));
    setNotes([r?.document.title, r?.document.date && fmtDay(r.document.date)].filter(Boolean).join(' — '));
    setConfidential(scan.isConfidential);
    const nat = r?.client.nationality ? byIso.get(r.client.nationality.value) : undefined;
    setLanguage(languageFor(nat));
    if (scan.clientId) { setMode('existing'); setTargetId(scan.clientId); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan, countries.length]);

  // Existing client: show what is on file and only pre-tick fields that are empty there.
  const { data: target } = useQuery({ queryKey: ['client', targetId], queryFn: () => api.get<ClientDetail>(`/clients/${targetId}`), enabled: mode === 'existing' && !!targetId });
  const current = (k: ScanClientField): string => {
    if (!target) return '';
    if (k === 'nationality') return target.nationality?.id ?? '';
    if (k === 'residenceCountry') return target.residenceCountry?.id ?? '';
    const v = (target as unknown as Record<string, unknown>)[k];
    return typeof v === 'string' ? (k === 'dateOfBirth' ? v.slice(0, 10) : v) : '';
  };
  useEffect(() => {
    if (mode !== 'existing' || !target) return;
    setClient((prev) => Object.fromEntries(SCAN_CLIENT_FIELDS.map((k) => [k, { ...prev[k], on: Boolean(prev[k].value) && !current(k) }])) as Record<ScanClientField, Row>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id, mode]);

  const apply = useMutation({
    mutationFn: (confirmDuplicate: boolean) => {
      const picked = Object.fromEntries(
        SCAN_CLIENT_FIELDS.filter((k) => client[k].on && client[k].value.trim()).map((k) => [API_KEY[k] ?? k, client[k].value.trim()]),
      );
      const pp = savePassport && can('clients:write') ? {
        documentType: passport.documentType.value || 'P',
        passportNumber: passport.passportNumber.value.replace(/\s+/g, ''),
        surname: passport.surname.value, givenNames: passport.givenNames.value, sex: passport.sex.value,
        nationalityId: passport.nationality.value, issuingCountryId: passport.issuingCountry.value,
        dateOfBirth: passport.dateOfBirth.value, placeOfBirth: passport.placeOfBirth.value, issueDate: passport.issueDate.value,
        expiryDate: passport.expiryDate.value, issuingAuthority: passport.issuingAuthority.value,
        // Only "verified" when the number saved is the one whose MRZ check digits passed.
        mrzVerified: Boolean(scan?.result?.mrz?.valid) && passport.passportNumber.value.replace(/\s+/g, '') === scan?.result?.passport?.passportNumber?.value,
      } : undefined;
      return api.post<{ clientId: string }>(`/scans/${scanId}/apply`, {
        ...(mode === 'new'
          ? { newClient: { preferredLanguage: language, ...picked, confirmDuplicate } }
          : { clientId: targetId, clientUpdate: can('clients:write') && Object.keys(picked).length ? picked : undefined }),
        passport: pp,
        document: { category, notes, isConfidential: confidential },
      });
    },
    onSuccess: (r) => {
      notify.ok(t('scan.applied'));
      refreshClientData(qc);
      qc.invalidateQueries({ queryKey: ['scans'] });
      qc.invalidateQueries({ queryKey: ['passport', r.clientId] });
      onApplied?.(r.clientId);
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'possible_duplicate') { setDups(e.details as ScanDetail['matches']); return; }
      setErrs(fieldErrors(e, t));
      notify.error(e);
    },
  });
  const retry = useMutation({ mutationFn: () => api.post(`/scans/${scanId}/retry`), onSuccess: () => { initFor.current = null; qc.invalidateQueries({ queryKey: ['scans'] }); }, onError: notify.error });
  const discard = useMutation({ mutationFn: () => api.del(`/scans/${scanId}`), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['scans'] }); onClose(); }, onError: notify.error });

  const title = scan ? `${t(`enums.scanKind.${scan.kind}`)} — ${scan.originalName}` : t('scan.review');
  const canSave = scan && ['READY', 'FAILED'].includes(scan.status) && (mode === 'existing' ? !!targetId : client.firstName.value.trim() && client.lastName.value.trim());
  const footer = scan && !['APPLIED'].includes(scan.status) && (
    <>
      <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} loading={discard.isPending} onClick={() => window.confirm(t('scan.discardConfirm')) && discard.mutate()}>{t('scan.discard')}</Button>
      {['READY', 'FAILED'].includes(scan.status) && <Button icon={<RefreshCw className="h-4 w-4" />} loading={retry.isPending} onClick={() => retry.mutate()}>{t('scan.retry')}</Button>}
      <span className="flex-1" />
      <Button onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" icon={<CheckCircle2 className="h-4 w-4" />} disabled={!canSave} loading={apply.isPending} onClick={() => apply.mutate(false)}>{mode === 'new' ? t('scan.createAndFile') : t('scan.saveAndFile')}</Button>
    </>
  );

  const setC = (k: ScanClientField, patch: Partial<Row>) => setClient((p) => ({ ...p, [k]: { ...p[k], ...patch } }));
  const setP = (k: ScanPassportField, patch: Partial<Row>) => setPassport((p) => ({ ...p, [k]: { ...p[k], ...patch } }));
  const r = scan?.result;
  const showPassport = scan && (scan.kind === 'PASSPORT' || Object.values(passport).some((x) => x.value));

  return (
    <Modal open onClose={onClose} title={title} footer={footer || undefined} xl>
      {!scan ? <Spinner /> : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="lg:sticky lg:top-0 lg:self-start"><ScanPreview scanId={scan.id} /></div>
          <div className="space-y-5">
            {scan.status === 'PROCESSING' && (
              <div className="flex items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><Spinner /><span>{t('scan.processing')}</span></div>
            )}
            {scan.status === 'APPLIED' && (
              <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
                {t('scan.alreadyApplied')} {scan.client && <Link className="font-semibold underline" to={`/clients/${scan.client.id}`} onClick={onClose}>{scan.client.firstName} {scan.client.lastName}</Link>}
              </div>
            )}
            {scan.status === 'FAILED' && <div className="rounded-xl bg-red-50 p-4 text-sm text-red-900">{t('scan.failed')}</div>}
            {r && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge color={r.engine === 'ai' ? 'violet' : 'blue'}>{t(`scan.engine.${r.engine}`)}</Badge>
                {r.mrz && (r.mrz.valid
                  ? <Badge color="green"><ShieldCheck className="h-3 w-3" />{t('scan.mrzValid')}</Badge>
                  : <Badge color="amber">{t('scan.mrzInvalid')}</Badge>)}
                {typeof r.ocrConfidence === 'number' && <span className="text-slate-500">{t('scan.ocrQuality', { pct: r.ocrConfidence })}</span>}
                <span className="ms-auto flex items-center gap-3 text-slate-500">
                  {(['high', 'medium', 'low'] as const).map((c) => <span key={c} className="inline-flex items-center gap-1"><Confidence c={c} />{t(`scan.confidence.${c}`)}</span>)}
                </span>
              </div>
            )}
            {r?.warnings.filter((w) => w !== 'mrz_check_failed').map((w) => (
              <div key={w} className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="h-4 w-4 shrink-0" />{t(`scan.warnings.${w}`, { defaultValue: w })}</div>
            ))}
            <p className="text-xs text-slate-500">{t('scan.reviewHint')}</p>

            {/* Who is this? */}
            {scan.status !== 'APPLIED' && scan.status !== 'PROCESSING' && (
              <Card title={t('scan.target')}>
                <div className="flex flex-wrap gap-2">
                  {can('clients:write') && <Button size="sm" variant={mode === 'new' ? 'primary' : 'secondary'} icon={<UserPlus className="h-4 w-4" />} onClick={() => setMode('new')}>{t('scan.newClient')}</Button>}
                  <Button size="sm" variant={mode === 'existing' ? 'primary' : 'secondary'} icon={<Users className="h-4 w-4" />} onClick={() => setMode('existing')}>{t('scan.existingClient')}</Button>
                </div>
                {(dups ?? scan.matches).length > 0 && (
                  <div className={cx('mt-3 rounded-xl p-3 text-sm', dups ? 'bg-red-50 text-red-900' : 'bg-brand-50 text-brand-900')}>
                    <div className="mb-2 font-semibold">{dups ? t('errors.possible_duplicate') : t('scan.matches')}</div>
                    <ul className="space-y-1.5">
                      {(dups ?? scan.matches).map((m) => (
                        <li key={m.id} className="flex flex-wrap items-center gap-2">
                          <span className="ltr font-mono text-xs">{m.reference}</span><span className="font-medium">{m.firstName} {m.lastName}</span>
                          {m.dateOfBirth && <span className="text-xs">{fmtDay(m.dateOfBirth)}</span>}
                          <span className="text-xs opacity-75">{m.reasons.map((x) => t(`client.duplicateReasons.${x}`, { defaultValue: x })).join(', ')}</span>
                          <Button size="sm" onClick={() => { setDups(null); setMode('existing'); setTargetId(m.id); }}>{t('scan.useThisClient')}</Button>
                        </li>
                      ))}
                    </ul>
                    {dups && <Button size="sm" className="mt-3" variant="danger" loading={apply.isPending} onClick={() => apply.mutate(true)}>{t('scan.createAnyway')}</Button>}
                  </div>
                )}
                {mode === 'existing' && (
                  <div className="mt-3">
                    {targetId && target
                      ? <div className="flex items-center gap-2 text-sm"><span className="ltr font-mono text-xs">{target.reference}</span><Link to={`/clients/${target.id}`} className="font-semibold text-brand-700 hover:underline" onClick={onClose}>{target.firstName} {target.lastName}</Link><Button size="sm" variant="ghost" onClick={() => setTargetId(null)}>{t('scan.changeClient')}</Button></div>
                      : <ClientPicker value={targetId} onChange={(id) => setTargetId(id)} />}
                  </div>
                )}
                {mode === 'new' && (
                  <Field label={t('client.fields.preferredLanguage')} className="mt-3 max-w-xs">
                    <Select value={language} onChange={(e) => setLanguage(e.target.value as Language)}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select>
                  </Field>
                )}
              </Card>
            )}

            {/* Client details */}
            {scan.status !== 'APPLIED' && scan.status !== 'PROCESSING' && (mode === 'new' || can('clients:write')) && (
              <Card title={t('client.personal')} bodyClass="p-0">
                <div className="divide-y divide-slate-100">
                  {SCAN_CLIENT_FIELDS.map((k) => {
                    const row = client[k];
                    const required = mode === 'new' && (k === 'firstName' || k === 'lastName');
                    const cur = mode === 'existing' ? current(k) : '';
                    const err = errs[`newClient.${API_KEY[k] ?? k}`] ?? errs[`clientUpdate.${API_KEY[k] ?? k}`];
                    return (
                      <div key={k} className="grid grid-cols-[auto_minmax(0,9rem)_minmax(0,1fr)] items-center gap-3 px-4 py-2">
                        <input type="checkbox" aria-label={t('scan.useField')} className="h-4 w-4 rounded border-slate-300 text-brand-700" checked={row.on || required} disabled={required}
                          onChange={(e) => setC(k, { on: e.target.checked })} />
                        <label className="flex items-center gap-2 text-sm text-slate-600"><Confidence c={row.confidence} source={row.source} />{t(`client.fields.${k}`)}{required && ' *'}</label>
                        <div>
                          <FieldInput k={k} value={row.value} onChange={(v) => setC(k, { value: v, on: true })} />
                          {cur && <div className="mt-0.5 text-xs text-slate-500">{t('scan.onFile')}: {COUNTRY_FIELDS.has(k) ? name(countries.find((c) => c.id === cur)) : k === 'gender' ? t(`enums.gender.${cur}`) : k === 'dateOfBirth' ? fmtDay(cur) : <span className="ltr">{cur}</span>}</div>}
                          {err && <div className="mt-0.5 text-xs text-red-700">{err}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}

            {/* Passport */}
            {showPassport && scan.status !== 'APPLIED' && scan.status !== 'PROCESSING' && can('clients:write') && (
              <Card title={t('passport.title')} actions={<Checkbox label={t('scan.savePassport')} checked={savePassport} onChange={setSavePassport} />}>
                <div className={cx('grid gap-3 sm:grid-cols-2', !savePassport && 'opacity-50')}>
                  {SCAN_PASSPORT_FIELDS.map((k) => (
                    <Field key={k} label={t(`passport.fields.${k}`)} required={k === 'passportNumber'} error={errs[`passport.${k === 'nationality' ? 'nationalityId' : k === 'issuingCountry' ? 'issuingCountryId' : k}`]}>
                      <div className="flex items-center gap-2">
                        <Confidence c={passport[k].confidence} source={passport[k].source} />
                        <div className="flex-1"><PassportInput k={k} value={passport[k].value} onChange={(v) => setP(k, { value: v })} disabled={!savePassport} /></div>
                      </div>
                    </Field>
                  ))}
                </div>
              </Card>
            )}

            {/* Document */}
            {scan.status !== 'APPLIED' && scan.status !== 'PROCESSING' && (
              <Card title={t('scan.fileAs')}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('document.category')}>
                    <Select value={category} onChange={(e) => setCategory(e.target.value)}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`enums.docCategory.${c}`)}</option>)}</Select>
                  </Field>
                  <Field label={t('common.notes')}><Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} /></Field>
                </div>
                {can('documents:confidential') && <div className="mt-3"><Checkbox label={t('document.confidential')} checked={confidential} onChange={setConfidential} /></div>}
              </Card>
            )}

            {r?.text && (
              <details className="rounded-xl border border-slate-200 p-3 text-sm">
                <summary className="cursor-pointer font-medium text-slate-600">{t('scan.recognisedText')}</summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs text-slate-600">{r.text}</pre>
              </details>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function FieldInput({ k, value, onChange }: { k: ScanClientField; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  if (k === 'dateOfBirth') return <Input type="date" value={value} onChange={(e) => onChange(e.target.value)} />;
  if (k === 'gender') return <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder="—">{GENDERS.map((g) => <option key={g} value={g}>{t(`enums.gender.${g}`)}</option>)}</Select>;
  if (COUNTRY_FIELDS.has(k)) return <CountrySelect value={value || null} onChange={(id) => onChange(id ?? '')} />;
  const ltr = ['email', 'phone', 'whatsapp', 'emergencyContactPhone'].includes(k);
  return <Input value={value} dir={ltr ? 'ltr' : undefined} type={k === 'email' ? 'email' : 'text'} placeholder={ltr && k !== 'email' ? '+33…' : undefined} onChange={(e) => onChange(e.target.value)} />;
}

function PassportInput({ k, value, onChange, disabled }: { k: ScanPassportField; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  if (['dateOfBirth', 'issueDate', 'expiryDate'].includes(k)) return <Input type="date" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  if (k === 'sex') return <Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="—">{['F', 'M', 'X'].map((s) => <option key={s} value={s}>{s}</option>)}</Select>;
  if (COUNTRY_FIELDS.has(k)) return <CountrySelect value={value || null} onChange={(id) => onChange(id ?? '')} />;
  return <Input value={value} disabled={disabled} dir={k === 'passportNumber' || k === 'documentType' ? 'ltr' : undefined}
    className={k === 'passportNumber' ? 'font-mono uppercase' : undefined} onChange={(e) => onChange(k === 'passportNumber' ? e.target.value.toUpperCase() : e.target.value)} />;
}

/** Upload → review in one flow (used from a client's page). */
export function ScanFlowModal({ clientId, kind, onClose }: { clientId?: string; kind: ScanKind; onClose: () => void }) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<string[]>([]);
  if (queue.length) return <ScanReviewModal key={queue[0]} scanId={queue[0]} onClose={() => (queue.length > 1 ? setQueue(queue.slice(1)) : onClose())} />;
  return (
    <Modal open onClose={onClose} title={t('scan.title')} wide>
      <ScanUploader clientId={clientId} defaultKind={kind} onUploaded={(s) => setQueue(s.map((x) => x.id))} />
    </Modal>
  );
}

export function ScanIntro(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="flex gap-3 text-sm text-slate-600">
      <ScanLine className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
      <p>{t('scan.intro')}</p>
    </div>
  );
}


// ── Settings (admin) ──────────────────────────────────────────────────
export function ScanSettingsCard() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['scan-settings'], queryFn: () => api.get<{ aiEnabled: boolean; retentionDays: number; aiConfigured: boolean; ocrLanguages: string[] }>('/settings/system/scanning') });
  const [ai, setAi] = useState(false);
  const [days, setDays] = useState('30');
  useEffect(() => { if (data) { setAi(data.aiEnabled); setDays(String(data.retentionDays)); } }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/settings/system/scanning', { aiEnabled: ai, retentionDays: Number(days) }),
    onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['scan-settings'] }); },
    onError: notify.error,
  });
  if (!data) return <Spinner />;
  return (
    <Card title={t('scan.settings.title')}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">{t('scan.settings.local', { langs: data.ocrLanguages.join(', ') })}</p>
        <div className="rounded-xl border border-slate-200 p-3">
          <Checkbox label={t('scan.settings.ai')} checked={ai} disabled={!data.aiConfigured} onChange={setAi} />
          <p className="mt-2 text-xs text-slate-500">{data.aiConfigured ? t('scan.settings.aiWarning') : t('scan.settings.aiNotConfigured')}</p>
        </div>
        <Field label={t('scan.settings.retention')} hint={t('scan.settings.retentionHint')}>
          <Input type="number" min={1} max={365} className="w-28" value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button>
      </div>
    </Card>
  );
}
