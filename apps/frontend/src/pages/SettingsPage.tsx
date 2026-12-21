import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { DOCUMENT_CATEGORIES, LANGUAGES, ROLE_KEYS, type ClinicSettings, type Language, type ReadinessConfig } from '@ivf/shared';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { ScanSettingsCard } from '@/features/Scanning';
import { useAuth } from '@/lib/auth';
import { setLanguage } from '@/i18n';
import { CalendarCard, ChecklistEditor, IntegrationsSettings, MfaCard, RetentionSettings, SecuritySettings } from '@/features/FeaturePack';
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea, fieldErrors, useNotify, PasswordInput } from '@/components/ui';

type Tab = 'profile' | 'clinic' | 'treatments' | 'doctors' | 'locations' | 'templates' | 'checklists' | 'integrations' | 'security' | 'users' | 'audit';

export function SettingsPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const admin = can('settings:manage');
  const tabs: { key: Tab; label: string }[] = [
    { key: 'profile', label: t('settings.profile') },
    ...(admin ? [
      { key: 'clinic' as Tab, label: `${t('settings.clinic')} · ${t('settings.readiness')}` },
      { key: 'treatments' as Tab, label: t('settings.treatmentTypes') },
      { key: 'doctors' as Tab, label: t('settings.doctors') },
      { key: 'locations' as Tab, label: t('settings.locations') },
      { key: 'templates' as Tab, label: t('settings.templates') },
      { key: 'checklists' as Tab, label: t('checklist.title') },
      { key: 'integrations' as Tab, label: t('integrations.title') },
      { key: 'security' as Tab, label: `${t('mfa.security')} · ${t('gdpr.title')}` },
    ] : []),
    ...(can('users:manage') ? [{ key: 'users' as Tab, label: t('settings.users') }] : []),
    ...(can('audit:read') ? [{ key: 'audit' as Tab, label: t('settings.audit') }] : []),
  ];
  const [tab, setTab] = useState<Tab>('profile');
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'profile' && <Profile />}
      {tab === 'clinic' && <ClinicAndReadiness />}
      {tab === 'treatments' && (
        <RefTable path="treatment-types" queryKey="treatment-types" title={t('settings.treatmentTypes')}
          columns={[{ key: 'code', label: t('settings.code') }, { key: 'nameFr', label: t('settings.nameFr') }, { key: 'nameEn', label: t('settings.nameEn') }, { key: 'nameAr', label: t('settings.nameAr') }, { key: 'sortOrder', label: t('settings.sortOrder') }]}
          fields={[{ key: 'code', label: t('settings.code'), required: true, ltr: true }, { key: 'nameFr', label: t('settings.nameFr'), required: true }, { key: 'nameEn', label: t('settings.nameEn'), required: true }, { key: 'nameAr', label: t('settings.nameAr'), required: true, rtl: true }, { key: 'sortOrder', label: t('settings.sortOrder'), type: 'number' }]}
          empty={{ code: '', nameFr: '', nameEn: '', nameAr: '', sortOrder: 0, isActive: true }} />
      )}
      {tab === 'doctors' && (
        <RefTable path="doctors" queryKey="doctors" title={t('settings.doctors')}
          columns={[{ key: 'name', label: t('common.name') }, { key: 'specialty', label: t('settings.specialty') }, { key: 'email', label: t('client.fields.email') }, { key: 'phone', label: t('client.fields.phone') }]}
          fields={[{ key: 'name', label: t('common.name'), required: true }, { key: 'specialty', label: t('settings.specialty') }, { key: 'email', label: t('client.fields.email'), ltr: true }, { key: 'phone', label: t('client.fields.phone'), ltr: true }]}
          empty={{ name: '', specialty: '', email: '', phone: '', isActive: true }} />
      )}
      {tab === 'locations' && (
        <RefTable path="locations" queryKey="locations" title={t('settings.locations')}
          columns={[{ key: 'name', label: t('common.name') }, { key: 'address', label: t('settings.address') }, { key: 'isExclusive', label: t('settings.exclusive') }]}
          fields={[{ key: 'name', label: t('common.name'), required: true }, { key: 'address', label: t('settings.address') }, { key: 'isExclusive', label: t('settings.exclusive'), type: 'checkbox' }]}
          empty={{ name: '', address: '', isExclusive: false, isActive: true }} />
      )}
      {tab === 'templates' && (
        <RefTable path="templates" queryKey="templates" title={t('settings.templates')}
          hint={t('settings.placeholders', { vars: '{{firstName}} {{lastName}} {{reference}} {{clinicName}} {{clinicPhone}} {{appointmentDate}} {{appointmentLocation}} {{flightNumber}} {{arrivalDate}} {{hotelName}} {{checkIn}} {{checkOut}}' })}
          columns={[{ key: 'key', label: t('settings.key') }, { key: 'language', label: t('common.language') }, { key: 'name', label: t('common.name') }]}
          fields={[{ key: 'key', label: t('settings.key'), required: true, ltr: true }, { key: 'language', label: t('common.language'), type: 'language' }, { key: 'name', label: t('common.name'), required: true }, { key: 'subject', label: t('settings.subject') }, { key: 'body', label: t('settings.body'), type: 'textarea', required: true }]}
          empty={{ key: '', language: 'fr', name: '', subject: '', body: '', isActive: true }} />
      )}
      {tab === 'checklists' && <ChecklistEditor />}
      {tab === 'integrations' && <div className="space-y-4"><IntegrationsSettings /><ScanSettingsCard /></div>}
      {tab === 'security' && <div className="grid gap-4 lg:grid-cols-2"><SecuritySettings />{can('gdpr:manage') && <RetentionSettings />}</div>}
      {tab === 'users' && <Users />}
      {tab === 'audit' && <Audit />}
    </>
  );
}

function Profile() {
  const { t, i18n } = useTranslation();
  const { me, can } = useAuth();
  const notify = useNotify();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const pw = useMutation({
    mutationFn: () => api.post('/auth/change-password', { currentPassword: cur, newPassword: next }),
    onSuccess: () => { notify.ok(t('auth.passwordChanged')); setCur(''); setNext(''); setErrs({}); },
    onError: (e) => { setErrs(fieldErrors(e, t)); notify.error(e); },
  });
  const qc = useQueryClient();
  const { data: prefs } = useQuery({ queryKey: ['notif'], queryFn: () => api.get<{ overdueTaskAlerts: boolean; upcomingArrivals: boolean; dailyDigest: boolean }>('/settings/notifications') });
  const savePrefs = useMutation({ mutationFn: (b: object) => api.put('/settings/notifications', b), onSuccess: () => qc.invalidateQueries({ queryKey: ['notif'] }), onError: notify.error });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('settings.profile')}>
        <dl className="mb-4 text-sm"><dt className="text-slate-500">{me?.name}</dt><dd className="ltr">{me?.email}</dd><dd className="mt-1 flex gap-1">{me?.roles.map((r) => <Badge key={r} color="blue">{t(`enums.role.${r}`)}</Badge>)}</dd></dl>
        <Field label={t('settings.interfaceLanguage')}>
          <Select value={i18n.language} onChange={async (e) => { await setLanguage(e.target.value as Language); api.patch('/auth/me', { interfaceLanguage: e.target.value }).catch(() => {}); }}>
            {LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}
          </Select>
        </Field>
        {prefs && (
          <div className="mt-4 space-y-2">
            <div className="text-sm font-medium">{t('settings.notifications')}</div>
            {(['overdueTaskAlerts', 'upcomingArrivals', 'dailyDigest'] as const).map((k) => <div key={k}><Checkbox label={t(`settings.${k}`)} checked={prefs[k]} onChange={(v) => savePrefs.mutate({ [k]: v })} /></div>)}
          </div>
        )}
      </Card>
      <Card title={t('auth.changePassword')}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); pw.mutate(); }}>
          <Field label={t('auth.currentPassword')} error={errs.currentPassword}><PasswordInput autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label={t('auth.newPassword')} hint={t('settings.passwordHint')} error={errs.newPassword}><PasswordInput autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Button type="submit" variant="primary" loading={pw.isPending}>{t('common.save')}</Button>
        </form>
      </Card>
      <MfaCard />
      {can('appointments:read') && <CalendarCard />}
    </div>
  );
}

function ClinicAndReadiness() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['system'], queryFn: () => api.get<{ clinic: ClinicSettings; readiness: ReadinessConfig }>('/settings/system') });
  const [clinic, setClinic] = useState<ClinicSettings | null>(null);
  const [ready, setReady] = useState<ReadinessConfig | null>(null);
  useEffect(() => { if (data) { setClinic(data.clinic); setReady(data.readiness); } }, [data]);
  const save = useMutation({
    mutationFn: ({ url, body }: { url: string; body: unknown }) => api.put(url, body),
    onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['system'] }); qc.invalidateQueries({ queryKey: ['client'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
    onError: notify.error,
  });
  if (!clinic || !ready) return <Spinner />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('settings.clinic')}>
        <div className="space-y-3">
          <Field label={t('settings.clinicName')} required><Input value={clinic.clinicName} onChange={(e) => setClinic({ ...clinic, clinicName: e.target.value })} /></Field>
          <Field label={t('settings.clinicAddress')}><Input value={clinic.clinicAddress ?? ''} onChange={(e) => setClinic({ ...clinic, clinicAddress: e.target.value })} /></Field>
          <Field label={t('settings.clinicPhone')}><Input className="ltr" value={clinic.clinicPhone ?? ''} onChange={(e) => setClinic({ ...clinic, clinicPhone: e.target.value })} /></Field>
          <Field label={t('settings.clinicEmail')}><Input className="ltr" value={clinic.clinicEmail ?? ''} onChange={(e) => setClinic({ ...clinic, clinicEmail: e.target.value })} /></Field>
          <Field label={t('settings.windowDays')}><Input type="number" min={1} max={90} value={clinic.upcomingWindowDays} onChange={(e) => setClinic({ ...clinic, upcomingWindowDays: Number(e.target.value) })} /></Field>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ url: '/settings/system/clinic', body: clinic })}>{t('common.save')}</Button>
        </div>
      </Card>
      <Card title={t('settings.readiness')}>
        <p className="mb-3 text-xs text-slate-500">{t('readiness.note')}</p>
        <div className="space-y-2">
          <Checkbox label={t('settings.requireAppointment')} checked={ready.requireAppointmentConfirmed} onChange={(v) => setReady({ ...ready, requireAppointmentConfirmed: v })} />
          <Checkbox label={t('settings.requireFlight')} checked={ready.requireFlightConfirmed} onChange={(v) => setReady({ ...ready, requireFlightConfirmed: v })} />
          <Checkbox label={t('settings.requireAccommodation')} checked={ready.requireAccommodation} onChange={(v) => setReady({ ...ready, requireAccommodation: v })} />
          <Checkbox label={t('settings.requireTransfer')} checked={ready.requireTransfer} onChange={(v) => setReady({ ...ready, requireTransfer: v })} />
        </div>
        <div className="mt-4 text-sm font-medium">{t('settings.requiredDocs')}</div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {DOCUMENT_CATEGORIES.map((c) => (
            <Checkbox key={c} label={t(`enums.docCategory.${c}`)} checked={ready.requiredDocumentCategories.includes(c)}
              onChange={(v) => setReady({ ...ready, requiredDocumentCategories: v ? [...ready.requiredDocumentCategories, c] : ready.requiredDocumentCategories.filter((x) => x !== c) })} />
          ))}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label={t('settings.readyThreshold')}><Input type="number" min={1} max={100} value={ready.readyThreshold} onChange={(e) => setReady({ ...ready, readyThreshold: Number(e.target.value) })} /></Field>
          <Field label={t('settings.almostThreshold')}><Input type="number" min={0} max={100} value={ready.almostReadyThreshold} onChange={(e) => setReady({ ...ready, almostReadyThreshold: Number(e.target.value) })} /></Field>
        </div>
        <Button className="mt-4" variant="primary" loading={save.isPending} onClick={() => save.mutate({ url: '/settings/system/readiness', body: ready })}>{t('common.save')}</Button>
      </Card>
    </div>
  );
}

interface FieldDef { key: string; label: string; required?: boolean; type?: 'text' | 'number' | 'checkbox' | 'textarea' | 'language'; ltr?: boolean; rtl?: boolean }
type Row = Record<string, unknown> & { id: string; isActive: boolean };

/** Generic admin editor for small reference tables (add / edit / activate-deactivate — never hard delete). */
function RefTable({ path, queryKey, title, columns, fields, empty, hint }: { path: string; queryKey: string; title: string; columns: { key: string; label: string }[]; fields: FieldDef[]; empty: Record<string, unknown>; hint?: string }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: [queryKey, 'admin'], queryFn: () => api.get<Row[]>(`/settings/${path}`) });
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (row: Record<string, unknown>) => {
      const { id, createdAt: _c, updatedAt: _u, ...body } = row;
      if (body.sortOrder !== undefined) body.sortOrder = Number(body.sortOrder);
      return id ? api.patch(`/settings/${path}/${id}`, body) : api.post(`/settings/${path}`, body);
    },
    onSuccess: () => { notify.ok(); setEdit(null); qc.invalidateQueries({ queryKey: [queryKey] }); },
    onError: (e) => { setErrs(fieldErrors(e, t)); notify.error(e); },
  });
  return (
    <Card title={title} bodyClass="p-0" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrs({}); setEdit({ ...empty }); }}>{t('common.add')}</Button>}>
      {hint && <p className="ltr px-4 pt-3 text-xs text-slate-500">{hint}</p>}
      {isLoading ? <Spinner /> : !data?.length ? <Empty>{t('common.none')}</Empty> : (
        <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50"><tr>{columns.map((c) => <th key={c.key} className="th">{c.label}</th>)}<th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{data.map((r) => (
            <tr key={r.id} className={r.isActive ? '' : 'opacity-60'}>
              {columns.map((c) => <td key={c.key} className="td">{typeof r[c.key] === 'boolean' ? (r[c.key] ? t('common.yes') : t('common.no')) : c.key === 'language' ? t(`enums.lang.${r[c.key]}`) : String(r[c.key] ?? '—')}</td>)}
              <td className="td"><Badge color={r.isActive ? 'green' : 'gray'}>{r.isActive ? t('settings.active') : t('settings.inactive')}</Badge></td>
              <td className="td whitespace-nowrap text-end">
                <Button size="sm" variant="ghost" onClick={() => { setErrs({}); setEdit({ ...r }); }}>{t('common.edit')}</Button>
                <Button size="sm" variant="ghost" onClick={() => save.mutate({ id: r.id, isActive: !r.isActive })}>{r.isActive ? t('settings.deactivate') : t('settings.activate')}</Button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={title} footer={<><Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(edit)}>{t('common.save')}</Button></>}>
          <div className="space-y-3">
            {fields.map((f) => f.type === 'checkbox' ? (
              <Checkbox key={f.key} label={f.label} checked={!!edit[f.key]} onChange={(v) => setEdit({ ...edit, [f.key]: v })} />
            ) : (
              <Field key={f.key} label={f.label} required={f.required} error={errs[f.key]}>
                {f.type === 'textarea' ? <Textarea rows={8} value={String(edit[f.key] ?? '')} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} dir={edit.language === 'ar' ? 'rtl' : undefined} />
                  : f.type === 'language' ? <Select value={String(edit[f.key])} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select>
                  : <Input type={f.type === 'number' ? 'number' : 'text'} dir={f.rtl ? 'rtl' : f.ltr ? 'ltr' : undefined} value={String(edit[f.key] ?? '')} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />}
              </Field>
            ))}
          </div>
        </Modal>
      )}
    </Card>
  );
}

interface UserRow { id: string; email: string; name: string; isActive: boolean; interfaceLanguage: Language; lastLoginAt: string | null; roles: string[]; mfaEnabledAt?: string | null }
function Users() {
  const { t } = useTranslation();
  const notify = useNotify();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserRow[]>('/users') });
  const [edit, setEdit] = useState<(Partial<UserRow> & { password?: string }) | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (u: Partial<UserRow> & { password?: string }) => u.id
      ? api.patch(`/users/${u.id}`, { name: u.name, roles: u.roles, isActive: u.isActive, interfaceLanguage: u.interfaceLanguage, ...(u.password ? { password: u.password } : {}) })
      : api.post('/users', { email: u.email, name: u.name, roles: u.roles, password: u.password, interfaceLanguage: u.interfaceLanguage }),
    onSuccess: () => { notify.ok(); setEdit(null); qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['staff'] }); },
    onError: (e) => { setErrs(fieldErrors(e, t)); notify.error(e); },
  });
  const resetMfa = useMutation({ mutationFn: (id: string) => api.post(`/users/${id}/reset-mfa`), onSuccess: () => { notify.ok(); qc.invalidateQueries({ queryKey: ['users'] }); }, onError: notify.error });
  return (
    <Card title={t('settings.users')} bodyClass="p-0" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrs({}); setEdit({ roles: ['coordinator'], interfaceLanguage: 'fr', isActive: true }); }}>{t('settings.newUser')}</Button>}>
      {isLoading ? <Spinner /> : (
        <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50"><tr><th className="th">{t('common.name')}</th><th className="th">{t('client.fields.email')}</th><th className="th">{t('settings.roles')}</th><th className="th">{t('settings.lastLogin')}</th><th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{data?.map((u) => (
            <tr key={u.id} className={u.isActive ? '' : 'opacity-60'}>
              <td className="td font-medium">{u.name}</td><td className="td ltr">{u.email}</td>
              <td className="td">{u.roles.map((r) => <Badge key={r} color="blue" className="me-1">{t(`enums.role.${r}`)}</Badge>)}</td>
              <td className="td">{fmtDateTime(u.lastLoginAt)}</td>
              <td className="td"><Badge color={u.isActive ? 'green' : 'gray'}>{u.isActive ? t('settings.active') : t('settings.inactive')}</Badge> {u.mfaEnabledAt && <Badge color="green">2FA</Badge>}</td>
              <td className="td whitespace-nowrap text-end">
                {u.mfaEnabledAt && <Button size="sm" variant="ghost" loading={resetMfa.isPending} onClick={() => window.confirm(`${t('mfa.reset')} — ${u.name} ?`) && resetMfa.mutate(u.id)}>{t('mfa.reset')}</Button>}
                <Button size="sm" variant="ghost" onClick={() => { setErrs({}); setEdit({ ...u }); }}>{t('common.edit')}</Button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? t('common.edit') : t('settings.newUser')} footer={<><Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(edit)}>{t('common.save')}</Button></>}>
          <div className="space-y-3">
            <Field label={t('common.name')} required error={errs.name}><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            {!edit.id && <Field label={t('client.fields.email')} required error={errs.email}><Input type="email" className="ltr" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>}
            <Field label={edit.id ? t('settings.resetPassword') : t('settings.password')} required={!edit.id} hint={t('settings.passwordHint')} error={errs.password}>
              <PasswordInput autoComplete="new-password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </Field>
            <div>
              <div className="label">{t('settings.roles')}</div>
              <div className="grid gap-1 sm:grid-cols-2">
                {ROLE_KEYS.map((r) => <Checkbox key={r} label={t(`enums.role.${r}`)} checked={!!edit.roles?.includes(r)} onChange={(v) => setEdit({ ...edit, roles: v ? [...(edit.roles ?? []), r] : (edit.roles ?? []).filter((x) => x !== r) })} />)}
              </div>
              {errs.roles && <p className="mt-1 text-xs text-red-600">{errs.roles}</p>}
            </div>
            <Field label={t('settings.interfaceLanguage')}><Select value={edit.interfaceLanguage} onChange={(e) => setEdit({ ...edit, interfaceLanguage: e.target.value as Language })}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
            {edit.id && <Checkbox label={t('settings.active')} checked={!!edit.isActive} onChange={(v) => setEdit({ ...edit, isActive: v })} />}
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Audit() {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['audit', page, entity], queryFn: () => api.get<{ total: number; items: { id: string; action: string; entity: string; entityId: string | null; clientId: string | null; ip: string | null; createdAt: string; details: unknown; user: { name: string; email: string } | null }[] }>(`/audit?page=${page}${entity ? `&entity=${entity}` : ''}`) });
  const pages = data ? Math.max(1, Math.ceil(data.total / 100)) : 1;
  return (
    <Card title={t('settings.audit')} bodyClass="p-0" actions={<Select className="w-48" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} placeholder={t('common.all')}>{['client', 'appointment', 'document', 'flight_booking', 'user', 'clinical_note', 'import_job', 'task'].map((x) => <option key={x} value={x}>{x}</option>)}</Select>}>
      {isLoading ? <Spinner /> : (
        <>
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100 text-sm">
            <thead className="bg-slate-50"><tr><th className="th">{t('settings.when')}</th><th className="th">{t('settings.user')}</th><th className="th">{t('settings.action')}</th><th className="th">{t('settings.entity')}</th><th className="th">IP</th><th className="th">{t('common.details')}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{data?.items.map((a) => (
              <tr key={a.id}>
                <td className="td whitespace-nowrap">{fmtDateTime(a.createdAt)}</td><td className="td">{a.user?.name ?? '—'}</td><td className="td font-medium">{a.action}</td>
                <td className="td">{a.entity}</td><td className="td ltr text-xs">{a.ip}</td>
                <td className="td ltr max-w-md truncate text-xs text-slate-500">{a.details ? JSON.stringify(a.details) : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm">
            <span className="text-slate-500">{t('common.page', { page, pages })}</span>
            <div className="flex gap-2"><Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('common.previous')}</Button><Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('common.next')}</Button></div>
          </div>
        </>
      )}
    </Card>
  );
}
