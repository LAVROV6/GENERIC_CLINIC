import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { Copy, MessageCircle, Mail } from 'lucide-react';
import {
  ARRANGEMENT_STATUSES, COMMUNICATION_CHANNELS, DOCUMENT_CATEGORIES, FLIGHT_DIRECTIONS, FLIGHT_STATUSES, LANGUAGES, MESSAGE_CATEGORIES,
  PAYMENT_STATUSES, TASK_PRIORITIES, TRANSFER_TYPES, TREATMENT_STATUSES, CLINIC_AIRPORTS,
} from '@ivf/shared';
import { api, ApiError } from '@/lib/api';
import { fromLocalInput, toDateInput, toLocalInput, fmtDateTime } from '@/lib/format';
import type { Accommodation, Appointment, ClientTreatment, Communication, DocumentRow, Flight, Payment, Task, Transfer } from '@/lib/types';
import { useForm } from '@/hooks/useForm';
import { useDoctors, useLocalName, useLocations, useStaff, useTemplates, useTreatmentTypes } from '@/hooks/useRefData';
import { useAuth } from '@/lib/auth';
import { Button, Checkbox, Field, Input, Modal, Select, Textarea, fieldErrors, useNotify } from '@/components/ui';
import { CountrySelect } from '@/components/CountrySelect';
import { ClientPicker } from '@/components/ClientPicker';

/** Shared save logic: invalidates every list that may show the record. */
function useSave<T>(fn: (body: T) => Promise<unknown>, onDone: () => void, setErrors?: (e: Record<string, string>) => void) {
  const qc = useQueryClient();
  const notify = useNotify();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      notify.ok();
      refreshClientData(qc);
      onDone();
    },
    onError: (e) => { setErrors?.(fieldErrors(e, t)); notify.error(e); },
  });
}

function Footer({ onClose, onSave, loading }: { onClose: () => void; onSave: () => void; loading: boolean }) {
  const { t } = useTranslation();
  return <><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={loading} onClick={onSave}>{t('common.save')}</Button></>;
}

// ── Treatment ─────────────────────────────────────────────────────────
export function TreatmentForm({ clientId, record, onClose }: { clientId: string; record?: ClientTreatment; onClose: () => void }) {
  const { t } = useTranslation();
  const name = useLocalName();
  const { data: types = [] } = useTreatmentTypes();
  const f = useForm({ treatmentTypeId: record?.treatmentTypeId ?? '', status: record?.status ?? 'PLANNED', plannedDate: toDateInput(record?.plannedDate), notes: record?.notes ?? '' });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/treatments/${record.id}`, f.values) : api.post(`/clients/${clientId}/treatments`, f.values)), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={t('tabs.treatment')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('appointment.treatment')} required error={f.errors.treatmentTypeId}>
          <Select {...f.bind('treatmentTypeId')} placeholder={t('common.select')}>{types.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</Select>
        </Field>
        <Field label={t('common.status')}><Select {...f.bind('status')}>{TREATMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.treatmentStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('client.fields.treatment') + ' — ' + t('common.date')}><Input type="date" {...f.bind('plannedDate')} /></Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} /></Field>
      </div>
    </Modal>
  );
}

// ── Appointment (create) ──────────────────────────────────────────────
export function AppointmentForm({ clientId, onClose, defaultStart }: { clientId?: string; onClose: () => void; defaultStart?: string }) {
  const { t } = useTranslation();
  const name = useLocalName();
  const { data: doctors = [] } = useDoctors();
  const { data: locations = [] } = useLocations();
  const { data: types = [] } = useTreatmentTypes();
  const [cid, setCid] = useState<string | null>(clientId ?? null);
  const [conflict, setConflict] = useState<{ startAt: string; clientReference: string; resource: string }[] | null>(null);
  const f = useForm({ appointmentType: '', treatmentTypeId: '', doctorId: '', locationId: '', startAt: defaultStart ?? '', durationMinutes: '30', status: 'REQUESTED', notes: '' });
  const qc = useQueryClient();
  const notify = useNotify();
  const save = useMutation({
    mutationFn: () => api.post('/appointments', { ...f.values, clientId: cid, startAt: fromLocalInput(f.values.startAt) }),
    onSuccess: () => { notify.ok(); refreshClientData(qc); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'appointment_conflict') setConflict(e.details as never);
      f.setErrors(fieldErrors(e, t));
      notify.error(e);
    },
  });
  return (
    <Modal open onClose={onClose} title={t('appointment.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate()} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!clientId && <Field label={t('common.client')} required className="sm:col-span-2" error={f.errors.clientId}><ClientPicker value={cid} onChange={(v) => setCid(v)} /></Field>}
        <Field label={t('appointment.type')} required error={f.errors.appointmentType} className="sm:col-span-2"><Input {...f.bind('appointmentType')} placeholder={t('appointment.typePlaceholder')} /></Field>
        <Field label={t('appointment.startAt')} required error={f.errors.startAt}><Input type="datetime-local" {...f.bind('startAt')} /></Field>
        <Field label={t('appointment.duration')} error={f.errors.durationMinutes}><Input type="number" min={5} step={5} {...f.bind('durationMinutes')} /></Field>
        <Field label={t('appointment.doctor')}><Select {...f.bind('doctorId')} placeholder="—">{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialty ? ` — ${d.specialty}` : ''}</option>)}</Select></Field>
        <Field label={t('appointment.location')}><Select {...f.bind('locationId')} placeholder="—">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label={t('appointment.treatment')}><Select {...f.bind('treatmentTypeId')} placeholder="—">{types.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</Select></Field>
        <Field label={t('common.status')} hint={t('appointment.notConfirmedNote')}>
          <Select {...f.bind('status')}>{(['REQUESTED', 'PENDING_CONFIRMATION'] as const).map((s) => <option key={s} value={s}>{t(`enums.appointmentStatus.${s}`)}</option>)}</Select>
        </Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} /></Field>
        {conflict && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 sm:col-span-2" role="alert">
            {t('appointment.conflict')}
            <ul className="mt-1 list-inside list-disc">{conflict.map((c, i) => <li key={i}>{fmtDateTime(c.startAt)} · <span className="ltr">{c.clientReference}</span></li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ── Appointment actions (status, reschedule, history) ─────────────────
export function AppointmentDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const name = useLocalName();
  const { data: a } = useQuery({ queryKey: ['appointments', 'detail', id], queryFn: () => api.get<Appointment>(`/appointments/${id}`) });
  const [mode, setMode] = useState<'view' | 'reschedule' | 'cancel'>('view');
  const [newStart, setNewStart] = useState('');
  const [note, setNote] = useState('');
  const status = useSave((b: { status: string; note?: string }) => api.post(`/appointments/${id}/status`, b), () => setMode('view'));
  const resched = useSave(() => api.post(`/appointments/${id}/reschedule`, { startAt: fromLocalInput(newStart), note }), () => setMode('view'));
  useEffect(() => { if (a) setNewStart(toLocalInput(a.startAt)); }, [a]);
  if (!a) return null;
  const closed = ['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(a.status);
  return (
    <Modal open onClose={onClose} title={`${a.appointmentType} — ${a.client?.firstName ?? ''} ${a.client?.lastName ?? ''}`} wide>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-500">{t('appointment.startAt')}</dt><dd className="font-medium">{fmtDateTime(a.startAt)} ({a.durationMinutes} {t('common.minutes')})</dd></div>
        <div><dt className="text-slate-500">{t('common.status')}</dt><dd><span className="font-medium">{t(`enums.appointmentStatus.${a.status}`)}</span>{a.confirmedAt && <span className="text-slate-500"> · {fmtDateTime(a.confirmedAt)}</span>}</dd></div>
        <div><dt className="text-slate-500">{t('appointment.doctor')}</dt><dd>{a.doctor?.name ?? '—'}</dd></div>
        <div><dt className="text-slate-500">{t('appointment.location')}</dt><dd>{a.location?.name ?? '—'}</dd></div>
        <div><dt className="text-slate-500">{t('appointment.treatment')}</dt><dd>{a.treatmentType ? name(a.treatmentType) : '—'}</dd></div>
        {a.cancellationReason && <div><dt className="text-slate-500">{t('appointment.cancelReason')}</dt><dd>{a.cancellationReason}</dd></div>}
        {a.notes && <div className="sm:col-span-2"><dt className="text-slate-500">{t('common.notes')}</dt><dd className="whitespace-pre-wrap">{a.notes}</dd></div>}
      </dl>

      {can('appointments:write') && mode === 'view' && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {!closed && a.status !== 'CONFIRMED' && <Button variant="success" loading={status.isPending} onClick={() => status.mutate({ status: 'CONFIRMED' })}>{t('appointment.confirm')}</Button>}
          {!closed && a.status === 'REQUESTED' && <Button onClick={() => status.mutate({ status: 'PENDING_CONFIRMATION' })}>{t('appointment.markPending')}</Button>}
          {!closed && <Button onClick={() => setMode('reschedule')}>{t('appointment.reschedule')}</Button>}
          {!closed && <Button onClick={() => status.mutate({ status: 'COMPLETED' })}>{t('appointment.markCompleted')}</Button>}
          {!closed && <Button onClick={() => status.mutate({ status: 'NO_SHOW' })}>{t('appointment.markNoShow')}</Button>}
          {!closed && <Button variant="danger" onClick={() => setMode('cancel')}>{t('appointment.cancel')}</Button>}
          {closed && <Button onClick={() => status.mutate({ status: 'REQUESTED' })}>{t('task.reopen')}</Button>}
        </div>
      )}
      {mode === 'reschedule' && (
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <Field label={t('appointment.newDate')}><Input type="datetime-local" value={newStart} onChange={(e) => setNewStart(e.target.value)} /></Field>
          <Field label={t('common.notes')}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex gap-2 sm:col-span-2"><Button onClick={() => setMode('view')}>{t('common.cancel')}</Button><Button variant="primary" loading={resched.isPending} onClick={() => resched.mutate(undefined)}>{t('appointment.reschedule')}</Button></div>
        </div>
      )}
      {mode === 'cancel' && (
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4">
          <Field label={t('appointment.cancelReason')}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex gap-2"><Button onClick={() => setMode('view')}>{t('common.back')}</Button><Button variant="danger" loading={status.isPending} onClick={() => status.mutate({ status: 'CANCELLED', note })}>{t('appointment.cancel')}</Button></div>
        </div>
      )}

      <h3 className="mt-6 mb-2 text-sm font-semibold">{t('appointment.history')}</h3>
      <ul className="space-y-1.5 text-sm">
        {a.history?.map((h) => (
          <li key={h.id} className="flex flex-wrap gap-x-2 text-slate-600">
            <span className="text-slate-400">{fmtDateTime(h.createdAt)}</span>
            <span>{h.changedBy?.name ?? '—'}</span>
            <span className="font-medium text-slate-800">
              {h.fromStatus && h.toStatus ? `${t(`enums.appointmentStatus.${h.fromStatus}`)} → ${t(`enums.appointmentStatus.${h.toStatus}`)}` : h.toStatus ? t(`enums.appointmentStatus.${h.toStatus}`) : h.action}
            </span>
            {h.previousStartAt && <span>{fmtDateTime(h.previousStartAt)} → {fmtDateTime(h.newStartAt)}</span>}
            {h.note && <span className="italic">“{h.note}”</span>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

// ── Flight ────────────────────────────────────────────────────────────
export function FlightForm({ clientId, record, documents, onClose }: { clientId: string; record?: Flight; documents: DocumentRow[]; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useForm({
    direction: record?.direction ?? 'OUTBOUND', airline: record?.airline ?? '', flightNumber: record?.flightNumber ?? '', departureAirport: record?.departureAirport ?? '',
    arrivalAirport: record?.arrivalAirport ?? (record ? '' : 'ECN'), departureCountryId: record?.departureCountryId ?? '', departureAt: toLocalInput(record?.departureAt),
    arrivalAt: toLocalInput(record?.arrivalAt), bookingReference: record?.bookingReference ?? '', status: record?.status ?? 'NOT_BOOKED',
    ticketDocumentId: record?.ticketDocumentId ?? '', notes: record?.notes ?? '',
  });
  const body = () => ({ ...f.values, departureAt: fromLocalInput(f.values.departureAt), arrivalAt: fromLocalInput(f.values.arrivalAt) });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/flights/${record.id}`, body()) : api.post(`/clients/${clientId}/flights`, body())), onClose, f.setErrors);
  const tickets = documents.filter((d) => d.category === 'FLIGHT_TICKET');
  return (
    <Modal open onClose={onClose} wide title={record ? t('flight.edit') : t('flight.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <p className="mb-4 text-xs text-slate-500">{t('flight.manualNote')}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('flight.direction')}><Select {...f.bind('direction')}>{FLIGHT_DIRECTIONS.map((d) => <option key={d} value={d}>{t(`enums.direction.${d}`)}</option>)}</Select></Field>
        <Field label={t('common.status')}><Select {...f.bind('status')}>{FLIGHT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.flightStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('flight.bookingReference')}><Input className="ltr uppercase" {...f.bind('bookingReference')} /></Field>
        <Field label={t('flight.airline')}><Input {...f.bind('airline')} /></Field>
        <Field label={t('flight.flightNumber')}><Input className="ltr uppercase" {...f.bind('flightNumber')} placeholder="AF1234" /></Field>
        <Field label={t('flight.departureCountry')}><CountrySelect value={f.values.departureCountryId} onChange={(v) => f.set('departureCountryId', v ?? '')} /></Field>
        <Field label={t('flight.departureAirport')}>
          <Input list="departure-airports" {...f.bind('departureAirport')} placeholder="CDG" />
          <datalist id="departure-airports">{['IST', 'SAW', 'ESB', 'CDG', 'ORY', 'BRU', 'GVA', 'CMN', 'ALG', 'TUN', 'DSS', 'ABJ', 'CAI', 'AMM', 'BEY', 'DXB', 'LHR'].map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label={t('flight.departureAt')} error={f.errors.departureAt}><Input type="datetime-local" {...f.bind('departureAt')} /></Field>
        <div />
        <Field label={t('flight.arrivalAirport')} hint={t('flight.airportHint')}>
          <Input list="clinic-airports" {...f.bind('arrivalAirport')} placeholder="ECN" />
          <datalist id="clinic-airports">{CLINIC_AIRPORTS.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
        </Field>
        <Field label={t('flight.arrivalAt')} error={f.errors.arrivalAt}><Input type="datetime-local" {...f.bind('arrivalAt')} /></Field>
        <Field label={t('flight.ticket')}><Select {...f.bind('ticketDocumentId')} placeholder="—">{tickets.map((d) => <option key={d.id} value={d.id}>{d.originalName}</option>)}</Select></Field>
        <Field label={t('common.notes')} className="sm:col-span-3"><Textarea {...f.bind('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

// ── Accommodation ─────────────────────────────────────────────────────
export function AccommodationForm({ clientId, record, documents, onClose }: { clientId: string; record?: Accommodation; documents: DocumentRow[]; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useForm({
    name: record?.name ?? '', address: record?.address ?? '', checkIn: toDateInput(record?.checkIn), checkOut: toDateInput(record?.checkOut),
    bookingReference: record?.bookingReference ?? '', status: record?.status ?? 'PENDING', documentId: record?.documentId ?? '', notes: record?.notes ?? '',
  });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/accommodation/${record.id}`, f.values) : api.post(`/clients/${clientId}/accommodation`, f.values)), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={t('accommodation.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('accommodation.name')} required error={f.errors.name} className="sm:col-span-2"><Input {...f.bind('name')} /></Field>
        <Field label={t('accommodation.address')} className="sm:col-span-2"><Input {...f.bind('address')} /></Field>
        <Field label={t('accommodation.checkIn')}><Input type="date" {...f.bind('checkIn')} /></Field>
        <Field label={t('accommodation.checkOut')}><Input type="date" {...f.bind('checkOut')} /></Field>
        <Field label={t('flight.bookingReference')}><Input className="ltr" {...f.bind('bookingReference')} /></Field>
        <Field label={t('common.status')}><Select {...f.bind('status')}>{ARRANGEMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.arrangementStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('accommodation.document')} className="sm:col-span-2">
          <Select {...f.bind('documentId')} placeholder="—">{documents.filter((d) => d.category === 'HOTEL_CONFIRMATION').map((d) => <option key={d.id} value={d.id}>{d.originalName}</option>)}</Select>
        </Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

// ── Transfer ──────────────────────────────────────────────────────────
export function TransferForm({ clientId, record, onClose }: { clientId: string; record?: Transfer; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useForm({
    type: record?.type ?? 'ARRIVAL', pickupAt: toLocalInput(record?.pickupAt), pickupLocation: record?.pickupLocation ?? '', destination: record?.destination ?? '',
    provider: record?.provider ?? '', dropOffArrangement: record?.dropOffArrangement ?? '', status: record?.status ?? 'PENDING', notes: record?.notes ?? '',
  });
  const body = () => ({ ...f.values, pickupAt: fromLocalInput(f.values.pickupAt) });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/transfers/${record.id}`, body()) : api.post(`/clients/${clientId}/transfers`, body())), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={t('transfer.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('transfer.type')}><Select {...f.bind('type')}>{TRANSFER_TYPES.map((s) => <option key={s} value={s}>{t(`enums.transferType.${s}`)}</option>)}</Select></Field>
        <Field label={t('common.status')}><Select {...f.bind('status')}>{ARRANGEMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.arrangementStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('transfer.pickupAt')}><Input type="datetime-local" {...f.bind('pickupAt')} /></Field>
        <Field label={t('transfer.provider')}><Input {...f.bind('provider')} /></Field>
        <Field label={t('transfer.pickupLocation')}>
          <Input list="transfer-places" {...f.bind('pickupLocation')} />
          <datalist id="transfer-places">{CLINIC_AIRPORTS.map((a) => <option key={a.code} value={a.name} />)}<option value="IVF clinic" /></datalist>
        </Field>
        <Field label={t('transfer.destination')}><Input list="transfer-places" {...f.bind('destination')} /></Field>
        <Field label={t('transfer.dropOff')} className="sm:col-span-2"><Input {...f.bind('dropOffArrangement')} /></Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

// ── Document upload / replace ─────────────────────────────────────────
export function DocumentUploadForm({ clientId, replace, onClose }: { clientId: string; replace?: DocumentRow; onClose: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [category, setCategory] = useState(replace?.category ?? 'PASSPORT');
  const [file, setFile] = useState<File | null>(null);
  const [confidential, setConfidential] = useState(false);
  const [notes, setNotes] = useState('');
  const save = useSave(() => {
    const form = new FormData();
    if (file) form.append('file', file);
    if (replace) return api.upload(`/documents/${replace.id}/replace`, form);
    form.append('category', category);
    form.append('isConfidential', String(confidential));
    if (notes) form.append('notes', notes);
    return api.upload(`/clients/${clientId}/documents`, form);
  }, onClose);
  return (
    <Modal open onClose={onClose} title={replace ? `${t('document.replace')} — ${replace.originalName}` : t('document.upload')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="space-y-4">
        {!replace && (
          <Field label={t('document.category')}><Select value={category} onChange={(e) => setCategory(e.target.value)}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`enums.docCategory.${c}`)}</option>)}</Select></Field>
        )}
        <Field label={t('document.file')} required hint={t('document.allowed', { mb: 15 })}>
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm file:me-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-800 hover:file:bg-brand-100" />
        </Field>
        {!replace && <Field label={t('common.notes')}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>}
        {!replace && can('documents:confidential') && <Checkbox label={t('document.confidential')} checked={confidential} onChange={setConfidential} />}
      </div>
    </Modal>
  );
}

// ── Task ──────────────────────────────────────────────────────────────
export function TaskForm({ clientId, record, onClose }: { clientId?: string; record?: Task; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: staff = [] } = useStaff();
  const { me } = useAuth();
  const [cid, setCid] = useState<string | null>(clientId ?? record?.clientId ?? null);
  const f = useForm({
    title: record?.title ?? '', description: record?.description ?? '', dueDate: toLocalInput(record?.dueDate), priority: record?.priority ?? 'MEDIUM',
    assignedToId: record?.assignedTo?.id ?? me?.id ?? '', notes: record?.notes ?? '',
  });
  const body = () => ({ ...f.values, clientId: cid, dueDate: fromLocalInput(f.values.dueDate) });
  const save = useSave(() => (record ? api.patch(`/tasks/${record.id}`, body()) : api.post('/tasks', body())), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={record ? t('common.edit') : t('task.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!clientId && !record && <Field label={`${t('common.client')} (${t('common.optional')})`} className="sm:col-span-2"><ClientPicker value={cid} onChange={(v) => setCid(v)} /></Field>}
        <Field label={t('task.titleField')} required error={f.errors.title} className="sm:col-span-2"><Input {...f.bind('title')} /></Field>
        <Field label={t('task.dueDate')}><Input type="datetime-local" {...f.bind('dueDate')} /></Field>
        <Field label={t('task.priority')}><Select {...f.bind('priority')}>{TASK_PRIORITIES.map((p) => <option key={p} value={p}>{t(`enums.taskPriority.${p}`)}</option>)}</Select></Field>
        <Field label={t('task.assignedTo')} className="sm:col-span-2"><Select {...f.bind('assignedToId')} placeholder="—">{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field label={t('task.description')} className="sm:col-span-2"><Textarea {...f.bind('description')} rows={2} /></Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

// ── Communication log ─────────────────────────────────────────────────
export function CommunicationForm({ clientId, defaultLanguage, record, onClose }: { clientId: string; defaultLanguage: string; record?: Communication; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useForm({
    occurredAt: toLocalInput(record?.occurredAt ?? new Date().toISOString()), channel: record?.channel ?? 'WHATSAPP', language: record?.language ?? defaultLanguage,
    category: record?.category ?? 'ENQUIRY', summary: record?.summary ?? '', followUpRequired: record?.followUpRequired ?? false, nextFollowUpAt: toLocalInput(record?.nextFollowUpAt),
  });
  const body = () => ({ ...f.values, occurredAt: fromLocalInput(f.values.occurredAt), nextFollowUpAt: f.values.followUpRequired ? fromLocalInput(f.values.nextFollowUpAt) : null });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/communications/${record.id}`, body()) : api.post(`/clients/${clientId}/communications`, body())), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={t('comm.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('common.date')}><Input type="datetime-local" {...f.bind('occurredAt')} /></Field>
        <Field label={t('comm.channel')}><Select {...f.bind('channel')}>{COMMUNICATION_CHANNELS.map((c) => <option key={c} value={c}>{t(`enums.channel.${c}`)}</option>)}</Select></Field>
        <Field label={t('comm.language')}><Select {...f.bind('language')}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
        <Field label={t('comm.category')}><Select {...f.bind('category')}>{MESSAGE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`enums.msgCategory.${c}`)}</option>)}</Select></Field>
        <Field label={t('comm.summary')} required error={f.errors.summary} className="sm:col-span-2"><Textarea {...f.bind('summary')} rows={3} /></Field>
        <div className="flex items-end"><Checkbox label={t('comm.followUpRequired')} checked={f.values.followUpRequired} onChange={(v) => f.set('followUpRequired', v)} /></div>
        {f.values.followUpRequired && <Field label={t('comm.nextFollowUpAt')}><Input type="datetime-local" {...f.bind('nextFollowUpAt')} /></Field>}
      </div>
    </Modal>
  );
}

// ── Template message (WhatsApp / e-mail click-to-send) ─────────────────
export function TemplateMessageModal({ clientId, clientLanguage, onClose }: { clientId: string; clientLanguage: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: templates = [] } = useTemplates();
  const [lang, setLang] = useState(clientLanguage);
  const [templateId, setTemplateId] = useState('');
  const [copied, setCopied] = useState(false);
  const list = templates.filter((x) => x.language === lang);
  const { data } = useQuery({
    queryKey: ['render', clientId, templateId],
    queryFn: () => api.get<{ body: string; subject: string; whatsappUrl: string | null; mailtoUrl: string | null; phone: string; whatsappApi?: boolean }>(`/communications/render?clientId=${clientId}&templateId=${templateId}`),
    enabled: !!templateId,
  });
  const [body, setBody] = useState('');
  useEffect(() => { if (data) setBody(data.body); }, [data]);
  const notify = useNotify();
  const qc = useQueryClient();
  const { can } = useAuth();
  const sendApi = useMutation({
    mutationFn: () => api.post('/communications/whatsapp/send', { clientId, body }),
    onSuccess: () => { notify.ok(t('waApi.sent')); refreshClientData(qc); },
    onError: notify.error,
  });
  const wa = data?.whatsappUrl ? data.whatsappUrl.split('?')[0] + `?text=${encodeURIComponent(body)}` : null;
  const mail = data?.mailtoUrl ? data.mailtoUrl.replace(/body=[^&]*/, `body=${encodeURIComponent(body)}`) : null;
  return (
    <Modal open onClose={onClose} title={t('comm.useTemplate')} wide>
      <p className="mb-3 text-xs text-slate-500">{t('comm.templateNote')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('comm.language')}><Select value={lang} onChange={(e) => { setLang(e.target.value); setTemplateId(''); }}>{LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}</Select></Field>
        <Field label={t('comm.templates')}><Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} placeholder={t('common.select')}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        {data && (
          <>
            {data.subject && <Field label={t('settings.subject')} className="sm:col-span-2"><Input readOnly value={data.subject} dir={lang === 'ar' ? 'rtl' : 'ltr'} /></Field>}
            <Field label={t('settings.body')} className="sm:col-span-2"><Textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} dir={lang === 'ar' ? 'rtl' : 'ltr'} /></Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {wa && <a href={wa} target="_blank" rel="noopener noreferrer"><Button variant="success" icon={<MessageCircle className="h-4 w-4" />}>{t('comm.openWhatsApp')}</Button></a>}
              {data.whatsappApi && can('communications:write') && <Button variant="success" loading={sendApi.isPending} icon={<MessageCircle className="h-4 w-4" />} onClick={() => sendApi.mutate()}>{t('waApi.send')}</Button>}
              {mail && <a href={mail}><Button icon={<Mail className="h-4 w-4" />}>{t('comm.openEmail')}</Button></a>}
              <Button icon={<Copy className="h-4 w-4" />} onClick={async () => { await navigator.clipboard.writeText(body); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? t('comm.copied') : t('comm.copy')}</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Payment ───────────────────────────────────────────────────────────
export function PaymentForm({ clientId, record, onClose }: { clientId: string; record?: Payment; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useForm({
    currency: record?.currency ?? 'EUR', packagePrice: record?.packagePrice ?? '', depositRequired: record?.depositRequired ?? '', amountReceived: record?.amountReceived ?? '',
    paymentDate: toDateInput(record?.paymentDate), paymentReference: record?.paymentReference ?? '', status: record?.status ?? 'NOT_STARTED', notes: record?.notes ?? '',
  });
  const save = useSave(() => (record ? api.patch(`/clients/${clientId}/payments/${record.id}`, f.values) : api.post(`/clients/${clientId}/payments`, f.values)), onClose, f.setErrors);
  return (
    <Modal open onClose={onClose} title={t('payment.new')} footer={<Footer onClose={onClose} onSave={() => save.mutate(undefined)} loading={save.isPending} />}>
      <p className="mb-3 text-xs text-slate-500">{t('payment.note')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('payment.currency')}><Select {...f.bind('currency')}>{['EUR', 'GBP', 'USD', 'TRY', 'MAD', 'DZD', 'TND', 'XOF', 'XAF', 'AED', 'SAR'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label={t('common.status')}><Select {...f.bind('status')}>{PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.paymentStatus.${s}`)}</option>)}</Select></Field>
        <Field label={t('payment.packagePrice')} error={f.errors.packagePrice}><Input type="number" min={0} step="0.01" {...f.bind('packagePrice')} /></Field>
        <Field label={t('payment.depositRequired')} error={f.errors.depositRequired}><Input type="number" min={0} step="0.01" {...f.bind('depositRequired')} /></Field>
        <Field label={t('payment.amountReceived')} error={f.errors.amountReceived}><Input type="number" min={0} step="0.01" {...f.bind('amountReceived')} /></Field>
        <Field label={t('payment.paymentDate')}><Input type="date" {...f.bind('paymentDate')} /></Field>
        <Field label={t('payment.paymentReference')} className="sm:col-span-2"><Input {...f.bind('paymentReference')} /></Field>
        <Field label={t('common.notes')} className="sm:col-span-2"><Textarea {...f.bind('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}
