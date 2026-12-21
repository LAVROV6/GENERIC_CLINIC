import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { APPOINTMENT_STATUSES } from '@ivf/shared';
import { api } from '@/lib/api';
import { CLINIC_TZ, fmtDateTime, fmtTime } from '@/lib/format';
import type { Appointment } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useDoctors } from '@/hooks/useRefData';
import { Button, Card, Empty, Input, PageHeader, Select, Spinner, StatusBadge, Tabs, cx } from '@/components/ui';
import { AppointmentDetail, AppointmentForm } from '@/features/forms';

type View = 'day' | 'week' | 'month' | 'list';
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const startOfWeek = (d: Date) => { const x = startOfDay(d); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); }; // Monday
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

const STATUS_BG: Record<string, string> = {
  CONFIRMED: 'border-s-emerald-500 bg-emerald-50', REQUESTED: 'border-s-amber-500 bg-amber-50', PENDING_CONFIRMATION: 'border-s-amber-500 bg-amber-50',
  RESCHEDULED: 'border-s-amber-500 bg-amber-50', CANCELLED: 'border-s-red-400 bg-red-50 line-through opacity-70', NO_SHOW: 'border-s-red-400 bg-red-50',
  COMPLETED: 'border-s-slate-400 bg-slate-50',
};

export function AppointmentsPage() {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const { data: doctors = [] } = useDoctors(false);
  const [view, setView] = useState<View>('week');
  const [cursor, setCursor] = useState(() => new Date());
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [doctorId, setDoctorId] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const locale = i18n.language === 'fr' ? 'fr-FR' : i18n.language === 'ar' ? 'ar-u-nu-latn' : i18n.language === 'tr' ? 'tr-TR' : 'en-GB';

  const range = useMemo(() => {
    if (view === 'day') return { from: startOfDay(cursor), to: addDays(startOfDay(cursor), 1) };
    if (view === 'week') { const s = startOfWeek(cursor); return { from: s, to: addDays(s, 7) }; }
    if (view === 'month') { const s = startOfWeek(startOfMonth(cursor)); return { from: s, to: addDays(s, 42) }; }
    return { from: startOfDay(cursor), to: addDays(startOfDay(cursor), 90) };
  }, [view, cursor]);
  const qs = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString(), ...(status ? { status } : {}), ...(doctorId ? { doctorId } : {}), ...(q ? { q } : {}) }).toString();
  const { data = [], isLoading } = useQuery({ queryKey: ['appointments', qs], queryFn: () => api.get<Appointment[]>(`/appointments?${qs}`) });
  const byDay = useMemo(() => {
    const m = new Map<string, Appointment[]>();
    data.forEach((a) => { const k = dayKey(new Date(a.startAt)); m.set(k, [...(m.get(k) ?? []), a]); });
    return m;
  }, [data]);

  const step = (dir: number) => setCursor((c) => (view === 'day' ? addDays(c, dir) : view === 'week' ? addDays(c, 7 * dir) : view === 'month' ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, 30 * dir)));
  const title = view === 'month'
    ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(cursor)
    : view === 'day' ? new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(cursor)
    : `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(range.from)} – ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(addDays(range.to, -1))}`;

  const Chip = ({ a }: { a: Appointment }) => (
    <button type="button" onClick={() => setOpenId(a.id)} className={cx('mb-1 block w-full truncate rounded border-s-4 px-1.5 py-1 text-start text-xs hover:shadow', STATUS_BG[a.status] ?? 'bg-slate-50')}>
      <b>{fmtTime(a.startAt)}</b> {a.client?.firstName} {a.client?.lastName}
      <span className="block truncate text-slate-500">{a.appointmentType}{a.doctor ? ` · ${a.doctor.name}` : ''}</span>
    </button>
  );
  const newAt = (d: Date) => `${dayKey(d)}T09:00`;

  return (
    <>
      <PageHeader title={t('appointment.title')} actions={can('appointments:write') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating('')}>{t('appointment.new')}</Button>} />
      <Card className="mb-4" bodyClass="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => step(-1)} aria-label={t('common.previous')}><ChevronLeft className="h-4 w-4 rtl:rotate-180" /></Button>
        <Button size="sm" onClick={() => setCursor(new Date())}>{t('common.today')}</Button>
        <Button size="sm" onClick={() => step(1)} aria-label={t('common.next')}><ChevronRight className="h-4 w-4 rtl:rotate-180" /></Button>
        <span className="mx-2 text-sm font-semibold capitalize">{title}</span>
        <div className="flex-1" />
        <Input className="w-44" placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} placeholder={`${t('common.status')}: ${t('common.all')}`}>
          {APPOINTMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.appointmentStatus.${s}`)}</option>)}
        </Select>
        <Select className="w-44" value={doctorId} onChange={(e) => setDoctorId(e.target.value)} placeholder={`${t('appointment.doctor')}: ${t('common.all')}`}>
          {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Card>
      <Tabs tabs={(['day', 'week', 'month', 'list'] as View[]).map((v) => ({ key: v, label: t(`appointment.views.${v}`) }))} value={view} onChange={setView} />

      {isLoading ? <Spinner /> : view === 'list' || view === 'day' ? (
        <Card bodyClass="p-0">
          {data.length === 0 ? <Empty>{t('appointment.none')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50"><tr><th className="th">{t('common.date')}</th><th className="th">{t('common.client')}</th><th className="th">{t('appointment.type')}</th><th className="th">{t('appointment.doctor')}</th><th className="th">{t('appointment.location')}</th><th className="th">{t('common.status')}</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map((a) => (
                    <tr key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(a.id)}>
                      <td className="td whitespace-nowrap font-medium">{fmtDateTime(a.startAt)}</td>
                      <td className="td">{a.client?.firstName} {a.client?.lastName} <span className="ltr text-xs text-slate-500">{a.client?.reference}</span></td>
                      <td className="td">{a.appointmentType}</td><td className="td">{a.doctor?.name ?? '—'}</td><td className="td">{a.location?.name ?? '—'}</td>
                      <td className="td"><StatusBadge group="appointmentStatus" value={a.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="card overflow-x-auto">
          <div className="grid min-w-[720px] grid-cols-7 border-b border-slate-200 bg-slate-50">
            {Array.from({ length: 7 }, (_, i) => addDays(range.from, i)).map((d) => (
              <div key={d.toISOString()} className="px-2 py-2 text-xs font-semibold uppercase text-slate-500">{new Intl.DateTimeFormat(locale, { weekday: 'short', ...(view === 'week' ? { day: 'numeric', month: 'short' } : {}) }).format(d)}</div>
            ))}
          </div>
          <div className="grid min-w-[720px] grid-cols-7">
            {Array.from({ length: view === 'week' ? 7 : 42 }, (_, i) => addDays(range.from, i)).map((d) => {
              const k = dayKey(d);
              const items = byDay.get(k) ?? [];
              const outside = view === 'month' && d.getMonth() !== cursor.getMonth();
              const isToday = k === dayKey(new Date());
              return (
                <div key={k} className={cx('group border-b border-e border-slate-100 p-1.5', view === 'week' ? 'min-h-[22rem]' : 'min-h-[7rem]', outside && 'bg-slate-50/60')}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className={cx('text-xs', isToday ? 'rounded-full bg-brand-700 px-1.5 font-semibold text-white' : outside ? 'text-slate-300' : 'text-slate-500')}>{d.getDate()}</span>
                    {can('appointments:write') && <button type="button" onClick={() => setCreating(newAt(d))} className="invisible rounded px-1 text-xs text-brand-700 hover:bg-brand-50 group-hover:visible" aria-label={t('appointment.new')}>+</button>}
                  </div>
                  {(view === 'month' ? items.slice(0, 3) : items).map((a) => <Chip key={a.id} a={a} />)}
                  {view === 'month' && items.length > 3 && <button type="button" className="text-xs text-brand-700" onClick={() => { setCursor(d); setView('day'); }}>+{items.length - 3}</button>}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {creating !== null && <AppointmentForm defaultStart={creating || undefined} onClose={() => setCreating(null)} />}
      {openId && <AppointmentDetail id={openId} onClose={() => { setOpenId(null); qc.invalidateQueries({ queryKey: ['appointments'] }); }} />}
    </>
  );
}
