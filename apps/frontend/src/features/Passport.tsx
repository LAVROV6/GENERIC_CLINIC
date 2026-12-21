import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, IdCard, Pencil, ScanLine, ShieldCheck, Trash2 } from 'lucide-react';
import { api, openFile } from '@/lib/api';
import { fmtDay, toDateInput } from '@/lib/format';
import { refreshClientData } from '@/lib/refresh';
import type { Passport } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useLocalName } from '@/hooks/useRefData';
import { useForm } from '@/hooks/useForm';
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, Textarea, fieldErrors, useNotify } from '@/components/ui';
import { CountrySelect } from '@/components/CountrySelect';
import { ScanFlowModal } from './Scanning';

const DAY = 86_400_000;
/** Expired / expires within 6 months (a common airline and border requirement) / valid. */
export function expiryState(expiry?: string | null): 'expired' | 'soon' | 'valid' | null {
  if (!expiry) return null;
  const left = new Date(expiry).getTime() - Date.now();
  return left < 0 ? 'expired' : left < 183 * DAY ? 'soon' : 'valid';
}
const EXPIRY_TONE = { expired: 'red', soon: 'amber', valid: 'green' } as const;

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-3 gap-2 py-1.5 text-sm"><dt className="text-slate-500">{label}</dt><dd className="col-span-2 break-words">{children || '—'}</dd></div>
);

export function PassportCard({ clientId, readOnly }: { clientId: string; readOnly?: boolean }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const name = useLocalName();
  const qc = useQueryClient();
  const notify = useNotify();
  const [show, setShow] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'scan' | null>(null);
  const { data: p, isLoading } = useQuery({ queryKey: ['passport', clientId], queryFn: () => api.get<Passport | null>(`/clients/${clientId}/passport`) });
  const del = useMutation({
    mutationFn: () => api.del(`/clients/${clientId}/passport`),
    onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['passport', clientId] }); refreshClientData(qc); },
    onError: notify.error,
  });
  const write = can('clients:write') && !readOnly;
  const state = expiryState(p?.expiryDate);
  const masked = p ? (show ? p.passportNumber : `•••• ${p.passportNumber.slice(-3)}`) : '';

  return (
    <Card
      title={<span className="flex items-center gap-2"><IdCard className="h-5 w-5 text-brand-600" />{t('passport.title')}</span>}
      actions={write && (
        <>
          {can('documents:write') && <Button size="sm" icon={<ScanLine className="h-4 w-4" />} onClick={() => setDialog('scan')}>{t('passport.scan')}</Button>}
          <Button size="sm" variant={p ? 'secondary' : 'primary'} icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>{p ? t('common.edit') : t('passport.add')}</Button>
        </>
      )}
    >
      {isLoading ? <Spinner /> : !p ? <Empty>{t('passport.none')}</Empty> : (
        <>
          <div className="mb-2 flex flex-wrap gap-2">
            {state && <Badge color={EXPIRY_TONE[state]}>{t(`passport.expiry.${state}`)}</Badge>}
            {p.mrzVerified && <Badge color="green"><ShieldCheck className="h-3 w-3" />{t('passport.mrzVerified')}</Badge>}
          </div>
          <dl className="divide-y divide-slate-100">
            <Row label={t('passport.fields.passportNumber')}>
              <span className="inline-flex items-center gap-2">
                <span className="ltr font-mono">{masked}</span>
                <button type="button" className="text-slate-400 hover:text-brand-700" onClick={() => setShow(!show)} aria-label={show ? t('passport.hide') : t('passport.show')}>
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </Row>
            <Row label={t('passport.nameAsPrinted')}>{[p.surname, p.givenNames].filter(Boolean).join(', ')}</Row>
            <Row label={t('passport.fields.issuingCountry')}>{p.issuingCountry && name(p.issuingCountry)}</Row>
            <Row label={t('passport.fields.nationality')}>{p.nationality && name(p.nationality)}</Row>
            <Row label={t('passport.fields.dateOfBirth')}>{p.dateOfBirth && fmtDay(p.dateOfBirth)}{p.placeOfBirth && ` — ${p.placeOfBirth}`}</Row>
            <Row label={t('passport.fields.issueDate')}>{p.issueDate && fmtDay(p.issueDate)}</Row>
            <Row label={t('passport.fields.expiryDate')}>{p.expiryDate && fmtDay(p.expiryDate)}</Row>
            {p.issuingAuthority && <Row label={t('passport.fields.issuingAuthority')}>{p.issuingAuthority}</Row>}
            {p.notes && <Row label={t('common.notes')}><span className="whitespace-pre-wrap">{p.notes}</span></Row>}
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {p.updatedBy && <span>{t('passport.updatedBy', { name: p.updatedBy.name, date: fmtDay(p.updatedAt) })}</span>}
            {p.sourceDocumentId && can('documents:read') && <Button size="sm" variant="ghost" onClick={() => openFile(`/documents/${p.sourceDocumentId}/download?inline=1`).catch(notify.error)}>{t('passport.viewScan')}</Button>}
            {write && <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} loading={del.isPending} onClick={() => window.confirm(t('common.confirmDelete')) && del.mutate()}>{t('common.delete')}</Button>}
          </div>
        </>
      )}
      {dialog === 'edit' && <PassportForm clientId={clientId} record={p ?? null} onClose={() => setDialog(null)} />}
      {dialog === 'scan' && <ScanFlowModal clientId={clientId} kind="PASSPORT" onClose={() => setDialog(null)} />}
    </Card>
  );
}

export function PassportForm({ clientId, record, onClose }: { clientId: string; record: Passport | null; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const notify = useNotify();
  const f = useForm({
    documentType: record?.documentType ?? 'P', passportNumber: record?.passportNumber ?? '', surname: record?.surname ?? '', givenNames: record?.givenNames ?? '',
    issuingCountryId: record?.issuingCountryId ?? '', nationalityId: record?.nationalityId ?? '', sex: record?.sex ?? '',
    dateOfBirth: toDateInput(record?.dateOfBirth), placeOfBirth: record?.placeOfBirth ?? '', issueDate: toDateInput(record?.issueDate),
    expiryDate: toDateInput(record?.expiryDate), issuingAuthority: record?.issuingAuthority ?? '', notes: record?.notes ?? '',
  });
  const save = useMutation({
    // Editing the number by hand means it is no longer the MRZ-verified one.
    mutationFn: () => api.put(`/clients/${clientId}/passport`, {
      ...f.values, sourceDocumentId: record?.sourceDocumentId ?? null,
      mrzVerified: Boolean(record?.mrzVerified && record.passportNumber === f.values.passportNumber.trim().toUpperCase()),
    }),
    onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['passport', clientId] }); refreshClientData(qc); onClose(); },
    onError: (e) => { f.setErrors(fieldErrors(e, t)); notify.error(e); },
  });
  const field = (k: keyof typeof f.values) => ({ value: f.values[k], onChange: (e: { target: { value: string } }) => f.set(k, e.target.value) });
  return (
    <Modal open onClose={onClose} title={t('passport.title')} wide
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('passport.fields.passportNumber')} required error={f.errors.passportNumber}><Input dir="ltr" className="font-mono uppercase" {...field('passportNumber')} /></Field>
        <Field label={t('passport.fields.documentType')} error={f.errors.documentType}><Input dir="ltr" maxLength={4} {...field('documentType')} /></Field>
        <Field label={t('passport.fields.surname')} error={f.errors.surname}><Input {...field('surname')} /></Field>
        <Field label={t('passport.fields.givenNames')} error={f.errors.givenNames}><Input {...field('givenNames')} /></Field>
        <Field label={t('passport.fields.issuingCountry')}><CountrySelect value={f.values.issuingCountryId || null} onChange={(v) => f.set('issuingCountryId', v ?? '')} /></Field>
        <Field label={t('passport.fields.nationality')}><CountrySelect value={f.values.nationalityId || null} onChange={(v) => f.set('nationalityId', v ?? '')} /></Field>
        <Field label={t('passport.fields.sex')}><Select {...field('sex')} placeholder="—">{['F', 'M', 'X'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
        <Field label={t('passport.fields.dateOfBirth')} error={f.errors.dateOfBirth}><Input type="date" {...field('dateOfBirth')} /></Field>
        <Field label={t('passport.fields.placeOfBirth')}><Input {...field('placeOfBirth')} /></Field>
        <Field label={t('passport.fields.issuingAuthority')}><Input {...field('issuingAuthority')} /></Field>
        <Field label={t('passport.fields.issueDate')} error={f.errors.issueDate}><Input type="date" {...field('issueDate')} /></Field>
        <Field label={t('passport.fields.expiryDate')} error={f.errors.expiryDate} hint={t('passport.expiryHint')}><Input type="date" {...field('expiryDate')} /></Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...field('notes')} /></Field>
      </div>
    </Modal>
  );
}
