import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { CLIENT_STATUSES, GENDERS, LANGUAGES, TREATMENT_PATHWAYS } from '@ivf/shared';
import { api, ApiError } from '@/lib/api';
import { toDateInput, fmtDay } from '@/lib/format';
import type { ClientListItem } from '@/lib/types';
import { useForm } from '@/hooks/useForm';
import { useCountries, useStaff } from '@/hooks/useRefData';
import { Button, Checkbox, Field, Input, Modal, Select, Textarea, fieldErrors, useNotify } from '@/components/ui';
import { CountrySelect } from '@/components/CountrySelect';
import { PhoneInput } from '@/components/PhoneInput';

interface Dup { id: string; reference: string; firstName: string; lastName: string; dateOfBirth: string | null; email: string | null; phone: string | null; archivedAt: string | null; reasons: string[] }

const empty = {
  firstName: '', lastName: '', dateOfBirth: '', gender: '', nationalityId: '', residenceCountryId: '', city: '',
  preferredLanguage: 'fr', email: '', phone: '', whatsapp: '', emergencyContactName: '', emergencyContactPhone: '',
  assignedCoordinatorId: '', source: '', adminNotes: '', status: 'ENQUIRY', accommodationRequired: true, transferRequired: true, needsFollowUp: false, treatmentPathway: '', consentAutoMessages: false,
};
type Values = typeof empty;

function fromClient(c: ClientListItem): Values {
  return {
    firstName: c.firstName, lastName: c.lastName, dateOfBirth: toDateInput(c.dateOfBirth), gender: c.gender ?? '', nationalityId: c.nationalityId ?? '',
    residenceCountryId: c.residenceCountryId ?? '', city: c.city ?? '', preferredLanguage: c.preferredLanguage, email: c.email ?? '', phone: c.phone ?? '',
    whatsapp: c.whatsapp ?? '', emergencyContactName: c.emergencyContactName ?? '', emergencyContactPhone: c.emergencyContactPhone ?? '',
    assignedCoordinatorId: c.assignedCoordinatorId ?? '', source: c.source ?? '', adminNotes: c.adminNotes ?? '', status: c.status,
    accommodationRequired: c.accommodationRequired, transferRequired: c.transferRequired, needsFollowUp: c.needsFollowUp, consentAutoMessages: c.consentAutoMessages ?? false,
    treatmentPathway: c.treatmentPathway ?? '',
  };
}

export function ClientFormModal({ open, onClose, client, onSaved }: { open: boolean; onClose: () => void; client?: ClientListItem; onSaved?: (c: { id: string }) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const notify = useNotify();
  const f = useForm<Values>(client ? fromClient(client) : empty);
  const { data: staff = [] } = useStaff();
  const { data: countries = [] } = useCountries();
  const [dups, setDups] = useState<Dup[] | null>(null);
  useEffect(() => { if (open) { f.setValues(client ? fromClient(client) : empty); f.setErrors({}); setDups(null); } }, [open, client?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const residenceIso = countries.find((c) => c.id === f.values.residenceCountryId)?.iso2;

  const save = useMutation({
    mutationFn: (confirmDuplicate: boolean) => {
      const body = { ...f.values, gender: f.values.gender || null, confirmDuplicate: confirmDuplicate || undefined };
      return client ? api.patch<{ id: string }>(`/clients/${client.id}`, body) : api.post<{ id: string }>('/clients', body);
    },
    onSuccess: (c) => {
      notify.ok();
      refreshClientData(qc);
      onClose();
      onSaved?.(c);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'possible_duplicate') return setDups(e.details as Dup[]);
      f.setErrors(fieldErrors(e, t));
      notify.error(e);
    },
  });

  // Live duplicate hint while typing (new clients only)
  const checkDuplicates = async () => {
    if (client || (!f.values.lastName && !f.values.email && !f.values.phone)) return;
    const found = await api.post<Dup[]>('/clients/check-duplicates', { ...f.values, gender: f.values.gender || null }).catch(() => []);
    setDups(found.length ? found : null);
  };

  const err = (k: string) => f.errors[k];
  return (
    <Modal open={open} onClose={onClose} wide title={client ? t('client.edit') : t('client.new')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          {dups && !client ? (
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(true)}>{t('client.saveAnyway')}</Button>
          ) : (
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(false)}>{t('common.save')}</Button>
          )}
        </>
      }>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(false); }} className="space-y-6">
        {dups && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">
            <div className="flex items-center gap-2 font-semibold text-amber-900"><AlertTriangle className="h-4 w-4" />{t('client.duplicateTitle')}</div>
            <p className="mt-1 text-amber-900">{t('client.duplicateText')}</p>
            <ul className="mt-2 space-y-1">
              {dups.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{d.firstName} {d.lastName}</span>
                  <span className="ltr text-slate-600">{d.reference}</span>
                  {d.dateOfBirth && <span className="text-slate-600">{fmtDay(d.dateOfBirth)}</span>}
                  <span className="text-amber-800">({d.reasons.map((r) => t(`client.duplicateReasons.${r}`)).join(', ')})</span>
                  <Link to={`/clients/${d.id}`} onClick={onClose} className="text-brand-700 underline">{t('client.openExisting')}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <fieldset>
          <legend className="mb-3 text-sm font-semibold text-slate-800">{t('client.personal')}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('client.fields.firstName')} required error={err('firstName')}><Input {...f.bind('firstName')} onBlur={checkDuplicates} autoComplete="off" /></Field>
            <Field label={t('client.fields.lastName')} required error={err('lastName')}><Input {...f.bind('lastName')} onBlur={checkDuplicates} autoComplete="off" /></Field>
            <Field label={t('client.fields.dateOfBirth')} error={err('dateOfBirth')}><Input type="date" {...f.bind('dateOfBirth')} onBlur={checkDuplicates} /></Field>
            <Field label={t('client.fields.gender')} hint={t('client.genderHint')}>
              <Select {...f.bind('gender')} placeholder="—">{GENDERS.map((g) => <option key={g} value={g}>{t(`enums.gender.${g}`)}</option>)}</Select>
            </Field>
            <Field label={t('client.fields.nationality')}><CountrySelect value={f.values.nationalityId} onChange={(v) => f.set('nationalityId', v ?? '')} /></Field>
            <Field label={t('client.fields.residenceCountry')}><CountrySelect value={f.values.residenceCountryId} onChange={(v) => f.set('residenceCountryId', v ?? '')} /></Field>
            <Field label={t('client.fields.city')}><Input {...f.bind('city')} /></Field>
            <Field label={t('client.fields.preferredLanguage')} required>
              <Select {...f.bind('preferredLanguage')}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select>
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-3 text-sm font-semibold text-slate-800">{t('client.contact')}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('client.fields.email')} error={err('email')}><Input type="email" className="ltr" {...f.bind('email')} onBlur={checkDuplicates} /></Field>
            <Field label={t('client.fields.phone')} error={err('phone')}><PhoneInput value={f.values.phone} defaultIso2={residenceIso} onChange={(v) => f.set('phone', v)} /></Field>
            <Field label={t('client.fields.whatsapp')} error={err('whatsapp')}><PhoneInput value={f.values.whatsapp} defaultIso2={residenceIso} onChange={(v) => f.set('whatsapp', v)} /></Field>
            <div />
            <Field label={t('client.fields.emergencyContactName')}><Input {...f.bind('emergencyContactName')} /></Field>
            <Field label={t('client.fields.emergencyContactPhone')} error={err('emergencyContactPhone')}><PhoneInput value={f.values.emergencyContactPhone} defaultIso2={residenceIso} onChange={(v) => f.set('emergencyContactPhone', v)} /></Field>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-3 text-sm font-semibold text-slate-800">{t('client.administrative')}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('client.fields.status')}>
              <Select {...f.bind('status')}>{CLIENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.clientStatus.${s}`)}</option>)}</Select>
            </Field>
            <Field label={t('client.fields.assignedCoordinator')}>
              <Select {...f.bind('assignedCoordinatorId')} placeholder="—">{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            </Field>
            <Field label={t('client.fields.treatmentPathway')} hint={t('client.pathwayHint')}>
              <Select {...f.bind('treatmentPathway')} placeholder="—">{TREATMENT_PATHWAYS.map((p) => <option key={p} value={p}>{t(`enums.pathway.${p}`)}</option>)}</Select>
            </Field>
            <Field label={t('client.fields.source')}><Input {...f.bind('source')} /></Field>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <Checkbox label={t('client.fields.accommodationRequired')} checked={f.values.accommodationRequired} onChange={(v) => f.set('accommodationRequired', v)} />
              <Checkbox label={t('client.fields.transferRequired')} checked={f.values.transferRequired} onChange={(v) => f.set('transferRequired', v)} />
              <Checkbox label={t('client.fields.needsFollowUp')} checked={f.values.needsFollowUp} onChange={(v) => f.set('needsFollowUp', v)} />
            </div>
            <div className="sm:col-span-2">
              <Checkbox label={t('consent.field')} checked={f.values.consentAutoMessages} onChange={(v) => f.set('consentAutoMessages', v)} />
              <p className="ms-6 text-xs text-slate-500">{t('consent.hint')}</p>
            </div>
            <Field label={t('client.fields.adminNotes')} className="sm:col-span-2"><Textarea {...f.bind('adminNotes')} rows={3} /></Field>
          </div>
        </fieldset>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
