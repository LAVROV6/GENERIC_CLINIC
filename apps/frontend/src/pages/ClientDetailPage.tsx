import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Pencil, Archive, ArchiveRestore, MessageCircle, Mail, Phone, Plus, FileDown, Eye, RefreshCw, Lock, ScanLine } from 'lucide-react';
import { formatPhoneInternational, whatsappLink, LANGUAGES, type Language } from '@ivf/shared';
import { api, downloadFile, openFile } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtDay, fmtMoney, fmtSize } from '@/lib/format';
import type { ClientDetail, PendingAction } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useLocalName } from '@/hooks/useRefData';
import { Badge, Button, Card, Empty, Field, PageHeader, Select, Spinner, StatusBadge, Tabs, Textarea, useNotify } from '@/components/ui';
import { ClientFormModal } from '@/features/ClientForm';
import { JourneyTracker, ReadinessCard } from '@/features/ClientWidgets';
import { ApplyChecklistButton, GdprActions, PartnerCard, QuotesCard } from '@/features/FeaturePack';
import { PassportCard } from '@/features/Passport';
import { ScanFlowModal, ScanList, ScanReviewModal } from '@/features/Scanning';
import { MEDICAL_DOCUMENT_CATEGORIES, type DocumentCategory } from '@ivf/shared';
import {
  AccommodationForm, AppointmentDetail, AppointmentForm, CommunicationForm, DocumentUploadForm, FlightForm, PaymentForm, TaskForm, TemplateMessageModal, TransferForm, TreatmentForm,
} from '@/features/forms';

type Tab = 'overview' | 'personal' | 'treatment' | 'appointments' | 'travel' | 'documents' | 'communications' | 'tasks' | 'reports' | 'payments' | 'clinical';
type Dialog = { kind: string; record?: unknown } | null;

const Ltr = ({ v }: { v?: string | null }) => (v ? <span className="ltr">{v}</span> : null);
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-3 gap-2 py-1.5 text-sm"><dt className="text-slate-500">{label}</dt><dd className="col-span-2 break-words">{children || '—'}</dd></div>
);

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const notify = useNotify();
  const { can } = useAuth();
  const name = useLocalName();
  const [tab, setTab] = useState<Tab>('overview');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editing, setEditing] = useState(false);
  const [docFilter, setDocFilter] = useState<'all' | 'medical' | 'other'>('all');
  const [reviewScan, setReviewScan] = useState<string | null>(null);
  const { data: c, isLoading } = useQuery({ queryKey: ['client', id], queryFn: () => api.get<ClientDetail>(`/clients/${id}`) });
  const { data: pending = [] } = useQuery({ queryKey: ['pending', id], queryFn: () => api.get<PendingAction[]>(`/tasks/pending-actions?clientId=${id}`), enabled: can('tasks:read') });
  const archive = useMutation({
    mutationFn: () => api.post(`/clients/${id}/${c?.archivedAt ? 'unarchive' : 'archive'}`),
    onSuccess: () => { notify.ok(); refreshClientData(qc); },
    onError: notify.error,
  });
  const invalidate = () => refreshClientData(qc);
  const patch = useMutation({ mutationFn: ({ url, body }: { url: string; body: unknown }) => api.patch(url, body), onSuccess: () => { notify.ok(); invalidate(); }, onError: notify.error });
  const del = useMutation({ mutationFn: (url: string) => api.del(url), onSuccess: () => { notify.ok(); invalidate(); }, onError: notify.error });

  if (isLoading || !c) return <Spinner />;
  const close = () => setDialog(null);
  const wa = whatsappLink(c.whatsapp ?? c.phone);
  const canTravel = can('travel:write');
  const outbound = c.flights.find((f) => f.direction === 'OUTBOUND' && f.status !== 'CANCELLED');
  const ret = c.flights.find((f) => f.direction === 'RETURN' && f.status !== 'CANCELLED');
  const confirmDel = (url: string) => window.confirm(t('common.confirmDelete')) && del.mutate(url);
  const isMedical = (cat: string) => MEDICAL_DOCUMENT_CATEGORIES.includes(cat as DocumentCategory);
  const visibleDocs = c.documents.filter((d) => docFilter === 'all' || (docFilter === 'medical') === isMedical(d.category));

  const tabs: { key: Tab; label: string; badge?: ReactNode }[] = [
    { key: 'overview', label: t('tabs.overview') },
    { key: 'personal', label: t('tabs.personal') },
    { key: 'treatment', label: t('tabs.treatment') },
    { key: 'appointments', label: t('tabs.appointments'), badge: <Badge>{c.appointments.length}</Badge> },
    { key: 'travel', label: t('tabs.travel') },
    { key: 'documents', label: t('tabs.documents'), badge: <Badge>{c.documents.length}</Badge> },
    { key: 'communications', label: t('tabs.communications') },
    { key: 'tasks', label: t('tabs.tasks'), badge: pending.length + c.tasks.filter((x) => x.status === 'OPEN').length ? <Badge color="amber">{pending.filter((p) => p.type !== 'upcoming_appointment').length + c.tasks.filter((x) => x.status === 'OPEN').length}</Badge> : undefined },
    ...(can('reports:export') ? [{ key: 'reports' as Tab, label: t('tabs.reports') }] : []),
    ...(can('payments:read') ? [{ key: 'payments' as Tab, label: t('tabs.payments') }] : []),
    ...(can('clinical:read') ? [{ key: 'clinical' as Tab, label: t('tabs.clinical') }] : []),
  ];

  return (
    <>
      <button type="button" onClick={() => nav(-1)} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t('common.back')}</button>
      <PageHeader
        title={`${c.firstName} ${c.lastName}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="ltr font-mono">{c.reference}</span>
            <StatusBadge group="clientStatus" value={c.status} />
            <Badge color="blue">{t(`enums.journey.${c.journeyStage}`)}</Badge>
            <span>· {t(`enums.lang.${c.preferredLanguage}`)}</span>
            {c.archivedAt && <Badge>{t('common.archived')}</Badge>}
            {c.anonymisedAt && <Badge color="red">{t('gdpr.anonymised')}</Badge>}
          </span>
        }
        actions={
          <>
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer"><Button size="sm" icon={<MessageCircle className="h-4 w-4" />}>WhatsApp</Button></a>}
            {c.email && <a href={`mailto:${c.email}`}><Button size="sm" icon={<Mail className="h-4 w-4" />}>E-mail</Button></a>}
            {c.phone && <a href={`tel:${c.phone}`}><Button size="sm" icon={<Phone className="h-4 w-4" />}>{t('comm.call')}</Button></a>}
            {can('communications:read') && <Button size="sm" onClick={() => setDialog({ kind: 'template' })}>{t('comm.useTemplate')}</Button>}
            {can('gdpr:manage') && <GdprActions client={c} />}
            {can('clients:write') && !c.anonymisedAt && <Button size="sm" variant="primary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>{t('common.edit')}</Button>}
            {can('clients:archive') && (
              <Button size="sm" icon={c.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} loading={archive.isPending}
                onClick={() => (c.archivedAt || window.confirm(t('client.archiveConfirm'))) && archive.mutate()}>
                {c.archivedAt ? t('common.unarchive') : t('common.archive')}
              </Button>
            )}
          </>
        }
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <JourneyTracker client={c} />
            <Card title={t('travel.summary')}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-medium uppercase text-slate-500">{t('travel.arrival')}</div>
                  <div className="text-sm font-medium">{fmtDateTime(outbound?.arrivalAt)}</div>
                  {outbound && <div className="ltr text-xs text-slate-500">{[outbound.airline, outbound.flightNumber].filter(Boolean).join(' ')} · {outbound.departureAirport ?? '?'} → {outbound.arrivalAirport ?? '?'}</div>}
                  {outbound && <StatusBadge group="flightStatus" value={outbound.status} />}
                </div>
                <div>
                  <div className="text-xs font-medium uppercase text-slate-500">{t('travel.departure')}</div>
                  <div className="text-sm font-medium">{fmtDateTime(ret?.departureAt)}</div>
                  {ret && <div className="ltr text-xs text-slate-500">{[ret.airline, ret.flightNumber].filter(Boolean).join(' ')} · {ret.departureAirport ?? '?'} → {ret.arrivalAirport ?? '?'}</div>}
                  {ret && <StatusBadge group="flightStatus" value={ret.status} />}
                </div>
                <div>
                  <div className="text-xs font-medium uppercase text-slate-500">{t('accommodation.title')}</div>
                  {!c.accommodationRequired && !c.accommodations.length ? <div className="text-sm text-slate-500">{t('travel.notRequired')}</div> :
                    c.accommodations.length ? c.accommodations.map((a) => <div key={a.id} className="text-sm">{a.name} · {fmtDay(a.checkIn)} → {fmtDay(a.checkOut)} <StatusBadge group="arrangementStatus" value={a.status} /></div>) : <div className="text-sm text-slate-500">—</div>}
                </div>
                <div>
                  <div className="text-xs font-medium uppercase text-slate-500">{t('transfer.title')}</div>
                  {!c.transferRequired && !c.transfers.length ? <div className="text-sm text-slate-500">{t('travel.notRequired')}</div> :
                    c.transfers.length ? c.transfers.map((x) => <div key={x.id} className="text-sm">{t(`enums.transferType.${x.type}`)} · {fmtDateTime(x.pickupAt)} <StatusBadge group="arrangementStatus" value={x.status} /></div>) : <div className="text-sm text-slate-500">—</div>}
                </div>
              </div>
            </Card>
            <Card title={t('tabs.appointments')} bodyClass="p-0">
              {c.appointments.length === 0 ? <Empty>{t('appointment.none')}</Empty> : (
                <ul className="divide-y divide-slate-100">
                  {c.appointments.map((a) => (
                    <li key={a.id}><button type="button" className="flex w-full items-center justify-between px-4 py-2 text-start text-sm hover:bg-slate-50" onClick={() => setDialog({ kind: 'apptDetail', record: a.id })}>
                      <span><b>{fmtDateTime(a.startAt)}</b> · {a.appointmentType}{a.doctor ? ` · ${a.doctor.name}` : ''}</span>
                      <StatusBadge group="appointmentStatus" value={a.status} />
                    </button></li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <div className="space-y-4">
            <ReadinessCard readiness={c.readiness} />
            <PartnerCard client={c} />
            <Card title={t('dashboard.pendingActions')} bodyClass="p-0">
              {pending.filter((p) => p.type !== 'upcoming_appointment').length === 0 ? <Empty>{t('task.noPending')}</Empty> : (
                <ul className="divide-y divide-slate-100">
                  {pending.filter((p) => p.type !== 'upcoming_appointment').map((p) => (
                    <li key={p.key} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                      <span>{t(`enums.pendingType.${p.type}`)}</span><StatusBadge group="severity" value={p.severity} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={t('client.contact')}>
              <dl>
                <Row label={t('client.fields.phone')}><Ltr v={formatPhoneInternational(c.phone)} /></Row>
                <Row label={t('client.fields.whatsapp')}><Ltr v={formatPhoneInternational(c.whatsapp)} /></Row>
                <Row label={t('client.fields.email')}><Ltr v={c.email} /></Row>
                <Row label={t('client.fields.residenceCountry')}>{[name(c.residenceCountry), c.city].filter((x) => x && x !== '—').join(', ')}</Row>
                <Row label={t('client.fields.treatmentPathway')}>{c.treatmentPathway && t(`enums.pathway.${c.treatmentPathway}`)}</Row>
                <Row label={t('client.fields.assignedCoordinator')}>{c.assignedCoordinator?.name}</Row>
              </dl>
            </Card>
          </div>
        </div>
      )}

      {tab === 'personal' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('client.personal')}>
            <dl className="divide-y divide-slate-100">
              <Row label={t('client.fields.reference')}><span className="ltr">{c.reference}</span></Row>
              <Row label={t('client.fields.firstName')}>{c.firstName}</Row>
              <Row label={t('client.fields.lastName')}>{c.lastName}</Row>
              <Row label={t('client.fields.dateOfBirth')}>{c.dateOfBirth && fmtDay(c.dateOfBirth)}</Row>
              <Row label={t('client.fields.gender')}>{c.gender && t(`enums.gender.${c.gender}`)}</Row>
              <Row label={t('client.fields.nationality')}>{name(c.nationality)}</Row>
              <Row label={t('client.fields.residenceCountry')}>{name(c.residenceCountry)}</Row>
              <Row label={t('client.fields.city')}>{c.city}</Row>
              <Row label={t('client.fields.preferredLanguage')}>{t(`enums.lang.${c.preferredLanguage}`)}</Row>
              <Row label={t('client.fields.email')}><Ltr v={c.email} /></Row>
              <Row label={t('client.fields.phone')}><Ltr v={formatPhoneInternational(c.phone)} /></Row>
              <Row label={t('client.fields.whatsapp')}><Ltr v={formatPhoneInternational(c.whatsapp)} /></Row>
              <Row label={t('client.fields.emergencyContactName')}>{c.emergencyContactName || c.emergencyContactPhone ? <>{c.emergencyContactName} <Ltr v={formatPhoneInternational(c.emergencyContactPhone)} /></> : null}</Row>
            </dl>
          </Card>
          <Card title={t('client.administrative')}>
            <dl className="divide-y divide-slate-100">
              <Row label={t('client.fields.registeredAt')}>{fmtDate(c.registeredAt)}</Row>
              <Row label={t('client.fields.assignedCoordinator')}>{c.assignedCoordinator?.name}</Row>
              <Row label={t('client.fields.treatmentPathway')}>{c.treatmentPathway && t(`enums.pathway.${c.treatmentPathway}`)}</Row>
              <Row label={t('client.fields.source')}>{c.source}</Row>
              <Row label={t('client.fields.status')}>{t(`enums.clientStatus.${c.status}`)}</Row>
              <Row label={t('client.fields.accommodationRequired')}>{c.accommodationRequired ? t('common.yes') : t('common.no')}</Row>
              <Row label={t('client.fields.transferRequired')}>{c.transferRequired ? t('common.yes') : t('common.no')}</Row>
              <Row label={t('client.fields.needsFollowUp')}>{c.needsFollowUp ? t('common.yes') : t('common.no')}</Row>
              <Row label={t('client.fields.adminNotes')}><span className="whitespace-pre-wrap">{c.adminNotes}</span></Row>
            </dl>
          </Card>
          <PassportCard clientId={c.id} readOnly={Boolean(c.anonymisedAt)} />
        </div>
      )}

      {tab === 'treatment' && (
        <Card title={t('tabs.treatment')} actions={can('clients:write') && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'treatment' })}>{t('common.add')}</Button>} bodyClass="p-0">
          {c.treatments.length === 0 ? <Empty>{t('common.none')}</Empty> : (
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50"><tr><th className="th">{t('appointment.treatment')}</th><th className="th">{t('common.status')}</th><th className="th">{t('common.date')}</th><th className="th">{t('common.notes')}</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {c.treatments.map((x) => (
                  <tr key={x.id}>
                    <td className="td font-medium">{name(x.treatmentType)}</td><td className="td"><StatusBadge group="treatmentStatus" value={x.status} /></td>
                    <td className="td">{fmtDay(x.plannedDate)}</td><td className="td whitespace-pre-wrap">{x.notes ?? '—'}</td>
                    <td className="td text-end">{can('clients:write') && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'treatment', record: x })}>{t('common.edit')}</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'appointments' && (
        <Card title={t('tabs.appointments')} actions={can('appointments:write') && <Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'appointment' })}>{t('appointment.new')}</Button>} bodyClass="p-0">
          {c.appointments.length === 0 ? <Empty>{t('appointment.none')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50"><tr><th className="th">{t('common.date')}</th><th className="th">{t('appointment.type')}</th><th className="th">{t('appointment.doctor')}</th><th className="th">{t('appointment.location')}</th><th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {c.appointments.map((a) => (
                    <tr key={a.id}>
                      <td className="td whitespace-nowrap font-medium">{fmtDateTime(a.startAt)}</td><td className="td">{a.appointmentType}</td>
                      <td className="td">{a.doctor?.name ?? '—'}</td><td className="td">{a.location?.name ?? '—'}</td>
                      <td className="td"><StatusBadge group="appointmentStatus" value={a.status} /></td>
                      <td className="td text-end"><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'apptDetail', record: a.id })}>{t('common.details')}</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'travel' && (
        <div className="space-y-4">
          <Card title={t('flight.title')} actions={canTravel && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'flight' })}>{t('flight.new')}</Button>} bodyClass="p-0">
            {c.flights.length === 0 ? <Empty>{t('common.none')}</Empty> : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100">
                  <thead className="bg-slate-50"><tr><th className="th">{t('flight.direction')}</th><th className="th">{t('flight.flightNumber')}</th><th className="th">{t('flight.departureAt')}</th><th className="th">{t('flight.arrivalAt')}</th><th className="th">{t('flight.bookingReference')}</th><th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {c.flights.map((f) => (
                      <tr key={f.id}>
                        <td className="td">{t(`enums.direction.${f.direction}`)}</td>
                        <td className="td ltr">{[f.airline, f.flightNumber].filter(Boolean).join(' ') || '—'}<div className="text-xs text-slate-500">{f.departureAirport ?? '?'} → {f.arrivalAirport ?? '?'}</div></td>
                        <td className="td whitespace-nowrap">{fmtDateTime(f.departureAt)}</td><td className="td whitespace-nowrap">{fmtDateTime(f.arrivalAt)}</td>
                        <td className="td ltr">{f.bookingReference ?? '—'}</td>
                        <td className="td"><StatusBadge group="flightStatus" value={f.status} />{f.confirmedAt && <div className="text-xs text-slate-500">{fmtDate(f.confirmedAt)}</div>}</td>
                        <td className="td whitespace-nowrap text-end">{canTravel && <><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'flight', record: f })}>{t('common.edit')}</Button><Button size="sm" variant="ghost" onClick={() => confirmDel(`/clients/${id}/flights/${f.id}`)}>{t('common.delete')}</Button></>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('accommodation.title')} actions={canTravel && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'accommodation' })}>{t('common.add')}</Button>} bodyClass="p-0">
              {!c.accommodationRequired && !c.accommodations.length ? <Empty>{t('travel.notRequired')}</Empty> : c.accommodations.length === 0 ? <Empty>{t('common.none')}</Empty> : (
                <ul className="divide-y divide-slate-100">
                  {c.accommodations.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-2 px-4 py-3 text-sm">
                      <div><div className="font-medium">{a.name}</div><div className="text-slate-500">{fmtDay(a.checkIn)} → {fmtDay(a.checkOut)}{a.bookingReference && <span className="ltr"> · {a.bookingReference}</span>}</div></div>
                      <div className="flex shrink-0 items-center gap-1"><StatusBadge group="arrangementStatus" value={a.status} />{canTravel && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'accommodation', record: a })}>{t('common.edit')}</Button>}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={t('transfer.title')} actions={canTravel && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'transfer' })}>{t('common.add')}</Button>} bodyClass="p-0">
              {!c.transferRequired && !c.transfers.length ? <Empty>{t('travel.notRequired')}</Empty> : c.transfers.length === 0 ? <Empty>{t('common.none')}</Empty> : (
                <ul className="divide-y divide-slate-100">
                  {c.transfers.map((x) => (
                    <li key={x.id} className="flex items-start justify-between gap-2 px-4 py-3 text-sm">
                      <div><div className="font-medium">{t(`enums.transferType.${x.type}`)} · {fmtDateTime(x.pickupAt)}</div><div className="text-slate-500">{x.pickupLocation ?? '?'} → {x.destination ?? '?'}{x.provider ? ` · ${x.provider}` : ''}</div></div>
                      <div className="flex shrink-0 items-center gap-1"><StatusBadge group="arrangementStatus" value={x.status} />{canTravel && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'transfer', record: x })}>{t('common.edit')}</Button>}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-4">
        {can('documents:write') && <ClientScans clientId={c.id} onOpen={setReviewScan} />}
        <Card title={t('document.title')} actions={<>
          <Select className="w-44" value={docFilter} onChange={(e) => setDocFilter(e.target.value as typeof docFilter)} aria-label={t('document.category')}>
            <option value="all">{t('common.all')}</option><option value="medical">{t('scan.medicalDocs')}</option><option value="other">{t('scan.otherDocs')}</option>
          </Select>
          {can('documents:write') && !c.anonymisedAt && <Button size="sm" icon={<ScanLine className="h-4 w-4" />} onClick={() => setDialog({ kind: 'scan' })}>{t('scan.scanAndExtract')}</Button>}
          {can('documents:write') && <Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'document' })}>{t('document.upload')}</Button>}
        </>} bodyClass="p-0">
          {visibleDocs.length === 0 ? <Empty>{t('document.none')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50"><tr><th className="th">{t('document.category')}</th><th className="th">{t('document.file')}</th><th className="th">{t('common.status')}</th><th className="th">{t('document.uploadedAt')}</th><th className="th" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleDocs.map((d) => (
                    <tr key={d.id}>
                      <td className="td">{t(`enums.docCategory.${d.category}`)}{d.isConfidential && <Lock className="ms-1 inline h-3.5 w-3.5 text-red-600" />}</td>
                      <td className="td"><span className="ltr">{d.originalName}</span><div className="text-xs text-slate-500">{fmtSize(d.sizeBytes)}</div></td>
                      <td className="td"><StatusBadge group="docStatus" value={d.status} /></td>
                      <td className="td whitespace-nowrap">{fmtDateTime(d.createdAt)}<div className="text-xs text-slate-500">{d.uploadedBy?.name}</div></td>
                      <td className="td whitespace-nowrap text-end">
                        <Button size="sm" variant="ghost" icon={<Eye className="h-4 w-4" />} onClick={() => openFile(`/documents/${d.id}/download?inline=1`).catch(notify.error)}>{t('document.preview')}</Button>
                        <Button size="sm" variant="ghost" icon={<FileDown className="h-4 w-4" />} onClick={() => downloadFile('GET', `/documents/${d.id}/download`).catch(notify.error)}>{t('common.download')}</Button>
                        {can('documents:write') && (
                          <>
                            {d.status !== 'VERIFIED' && <Button size="sm" variant="ghost" onClick={() => patch.mutate({ url: `/documents/${d.id}`, body: { status: 'VERIFIED' } })}>{t('document.markVerified')}</Button>}
                            <Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => setDialog({ kind: 'document', record: d })}>{t('document.replace')}</Button>
                            <Button size="sm" variant="ghost" onClick={() => confirmDel(`/documents/${d.id}`)}>{t('common.delete')}</Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </div>
      )}

      {tab === 'communications' && (
        <Card title={t('tabs.communications')} actions={can('communications:write') && <><Button size="sm" onClick={() => setDialog({ kind: 'template' })}>{t('comm.useTemplate')}</Button><Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'comm' })}>{t('comm.new')}</Button></>} bodyClass="p-0">
          {c.communications.length === 0 ? <Empty>{t('comm.none')}</Empty> : (
            <ul className="divide-y divide-slate-100">
              {c.communications.map((m) => (
                <li key={m.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{fmtDateTime(m.occurredAt)}</span>
                    {m.inbound && <Badge color="green">{t('waApi.inbound')}</Badge>}<Badge color="blue">{t(`enums.channel.${m.channel}`)}</Badge><Badge>{t(`enums.msgCategory.${m.category}`)}</Badge><span>{t(`enums.lang.${m.language}`)}</span><span>· {m.createdBy?.name}</span>
                    {m.followUpRequired && !m.followUpDoneAt && <Badge color="amber">{t('comm.followUpRequired')} {m.nextFollowUpAt && `· ${fmtDate(m.nextFollowUpAt)}`}</Badge>}
                    {m.followUpDoneAt && <Badge color="green">{t('comm.followUpDone')}</Badge>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{m.summary}</p>
                  {can('communications:write') && m.followUpRequired && !m.followUpDoneAt && (
                    <Button size="sm" className="mt-1" onClick={() => patch.mutate({ url: `/clients/${id}/communications/${m.id}`, body: { followUpDone: true } })}>{t('comm.followUpDone')}</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'tasks' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('task.automatic')} bodyClass="p-0">
            <p className="px-4 pt-3 text-xs text-slate-500">{t('task.autoNote')}</p>
            {pending.length === 0 ? <Empty>{t('task.noPending')}</Empty> : (
              <ul className="divide-y divide-slate-100">
                {pending.map((p) => <li key={p.key} className="flex items-center justify-between px-4 py-2 text-sm"><span>{t(`enums.pendingType.${p.type}`)} <span className="text-xs text-slate-500">{fmtDate(p.dueAt)}</span></span><StatusBadge group="severity" value={p.severity} /></li>)}
              </ul>
            )}
          </Card>
          <Card title={t('task.manual')} actions={can('tasks:write') && <><ApplyChecklistButton client={c} /><Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'task' })}>{t('task.new')}</Button></>} bodyClass="p-0">
            {c.tasks.length === 0 ? <Empty>{t('task.none')}</Empty> : (
              <ul className="divide-y divide-slate-100">
                {c.tasks.map((x) => {
                  const overdue = x.status === 'OPEN' && x.dueDate && new Date(x.dueDate) < new Date();
                  return (
                    <li key={x.id} className="flex items-start justify-between gap-2 px-4 py-2.5 text-sm">
                      <div>
                        <div className={x.status === 'DONE' ? 'text-slate-400 line-through' : 'font-medium'}>{x.title}</div>
                        <div className="text-xs text-slate-500">{fmtDateTime(x.dueDate)} · {x.assignedTo?.name ?? '—'} {overdue && <Badge color="red">{t('task.overdue')}</Badge>}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <StatusBadge group="taskPriority" value={x.priority} />
                        {can('tasks:write') && <Button size="sm" variant="ghost" onClick={() => patch.mutate({ url: `/tasks/${x.id}`, body: { status: x.status === 'DONE' ? 'OPEN' : 'DONE' } })}>{x.status === 'DONE' ? t('task.reopen') : t('task.markDone')}</Button>}
                        {can('tasks:write') && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'task', record: x })}>{t('common.edit')}</Button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'reports' && <ClientReports clientId={id} defaultLang={c.preferredLanguage} />}

      {tab === 'payments' && (
        <div className="space-y-4">
        <Card title={t('payment.title')} actions={can('payments:write') && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: 'payment' })}>{t('common.add')}</Button>} bodyClass="p-0">
          <p className="px-4 pt-3 text-xs text-slate-500">{t('payment.note')}</p>
          {!c.payments?.length ? <Empty>{t('common.none')}</Empty> : (
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50"><tr><th className="th">{t('payment.packagePrice')}</th><th className="th">{t('payment.depositRequired')}</th><th className="th">{t('payment.amountReceived')}</th><th className="th">{t('payment.outstanding')}</th><th className="th">{t('common.status')}</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {c.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="td">{fmtMoney(p.packagePrice, p.currency)}</td><td className="td">{fmtMoney(p.depositRequired, p.currency)}</td><td className="td">{fmtMoney(p.amountReceived, p.currency)}</td>
                    <td className="td font-medium">{p.packagePrice === null ? '—' : fmtMoney(Number(p.packagePrice) - Number(p.amountReceived), p.currency)}</td>
                    <td className="td"><StatusBadge group="paymentStatus" value={p.status} /></td>
                    <td className="td text-end">{can('payments:write') && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'payment', record: p })}>{t('common.edit')}</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <QuotesCard client={c} />
        </div>
      )}

      {tab === 'clinical' && <ClinicalNotes clientId={id} />}

      {/* Dialogs */}
      <ClientFormModal open={editing} onClose={() => setEditing(false)} client={c} />
      {dialog?.kind === 'treatment' && <TreatmentForm clientId={id} record={dialog.record as never} onClose={close} />}
      {dialog?.kind === 'appointment' && <AppointmentForm clientId={id} onClose={close} />}
      {dialog?.kind === 'apptDetail' && <AppointmentDetail id={dialog.record as string} onClose={() => { close(); refreshClientData(qc); }} />}
      {dialog?.kind === 'flight' && <FlightForm clientId={id} record={dialog.record as never} documents={c.documents} onClose={close} />}
      {dialog?.kind === 'accommodation' && <AccommodationForm clientId={id} record={dialog.record as never} documents={c.documents} onClose={close} />}
      {dialog?.kind === 'transfer' && <TransferForm clientId={id} record={dialog.record as never} onClose={close} />}
      {dialog?.kind === 'document' && <DocumentUploadForm clientId={id} replace={dialog.record as never} onClose={close} />}
      {dialog?.kind === 'scan' && <ScanFlowModal clientId={id} kind="MEDICAL" onClose={close} />}
      {reviewScan && <ScanReviewModal scanId={reviewScan} onClose={() => setReviewScan(null)} />}
      {dialog?.kind === 'task' && <TaskForm clientId={id} record={dialog.record as never} onClose={close} />}
      {dialog?.kind === 'comm' && <CommunicationForm clientId={id} defaultLanguage={c.preferredLanguage} onClose={close} />}
      {dialog?.kind === 'template' && <TemplateMessageModal clientId={id} clientLanguage={c.preferredLanguage} onClose={close} />}
      {dialog?.kind === 'payment' && <PaymentForm clientId={id} record={dialog.record as never} onClose={close} />}
      <div className="mt-6 text-xs text-slate-400"><Link to="/clients" className="hover:underline">{t('nav.clients')}</Link></div>
    </>
  );
}

function ClientReports({ clientId, defaultLang }: { clientId: string; defaultLang: Language }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const [lang, setLang] = useState<Language>(defaultLang);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (template: string, inline = false) => {
    setBusy(template);
    try {
      if (inline) await openFile(`/reports/clients/${clientId}/pdf?language=${lang}&template=${template}&inline=1`);
      else await downloadFile('GET', `/reports/clients/${clientId}/pdf?language=${lang}&template=${template}`);
    } catch (e) { notify.error(e); } finally { setBusy(null); }
  };
  return (
    <Card title={t('reports.pdfTitle')}>
      <div className="mb-4 max-w-xs">
        <Field label={t('reports.language')}><Select value={lang} onChange={(e) => setLang(e.target.value as Language)}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
      </div>
      <ul className="divide-y divide-slate-100">
        {(['itinerary', 'internal', 'appointments'] as const).map((tpl) => (
          <li key={tpl} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span className="font-medium">{t(`reports.templates.${tpl}`)}</span>
            <span className="flex gap-2">
              <Button size="sm" icon={<Eye className="h-4 w-4" />} onClick={() => run(tpl, true)}>{t('document.preview')}</Button>
              <Button size="sm" variant="primary" icon={<FileDown className="h-4 w-4" />} loading={busy === tpl} onClick={() => run(tpl)}>{t('common.download')}</Button>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500">{t('reports.restrictedNote')}</p>
    </Card>
  );
}

function ClinicalNotes({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const notify = useNotify();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const { data = [] } = useQuery({ queryKey: ['clinical', clientId], queryFn: () => api.get<{ id: string; body: string; createdAt: string; author: { name: string } | null }[]>(`/clients/${clientId}/clinical-notes`) });
  const add = useMutation({
    mutationFn: () => api.post(`/clients/${clientId}/clinical-notes`, { body }),
    onSuccess: () => { setBody(''); notify.ok(); qc.invalidateQueries({ queryKey: ['clinical', clientId] }); },
    onError: notify.error,
  });
  return (
    <Card title={<span className="inline-flex items-center gap-2"><Lock className="h-4 w-4 text-red-600" />{t('clinical.title')}</span>}>
      <p className="mb-3 text-xs text-slate-500">{t('clinical.restricted')}</p>
      {can('clinical:write') && (
        <div className="mb-4 space-y-2"><Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} /><Button variant="primary" size="sm" disabled={!body.trim()} loading={add.isPending} onClick={() => add.mutate()}>{t('clinical.add')}</Button></div>
      )}
      <ul className="space-y-3">
        {data.map((n) => <li key={n.id} className="rounded-md bg-slate-50 p-3 text-sm"><div className="mb-1 text-xs text-slate-500">{fmtDateTime(n.createdAt)} · {n.author?.name}</div><p className="whitespace-pre-wrap">{n.body}</p></li>)}
      </ul>
    </Card>
  );
}

/** Scans of this client still waiting for review (shown above the documents). */
function ClientScans({ clientId, onOpen }: { clientId: string; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const { data = [] } = useQuery({ queryKey: ['scans', clientId, 'count'], queryFn: () => api.get<{ id: string }[]>(`/scans?clientId=${clientId}`) });
  if (!data.length) return null;
  return <Card title={t('scan.waiting')} bodyClass="p-0"><ScanList clientId={clientId} onOpen={onOpen} /></Card>;
}
