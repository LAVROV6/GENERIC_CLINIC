import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { UserPlus, PlaneLanding, PlaneTakeoff, Search, Users, CalendarDays, AlertTriangle, CheckCircle2, ChevronRight, type LucideIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { Appointment, ClientListItem, Flight, PendingAction } from '@/lib/types';
import { Badge, Button, Card, Empty, Input, PageHeader, Spinner, StatusBadge, cx } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { ClientFormModal } from '@/features/ClientForm';
import { useLocalName } from '@/hooks/useRefData';

interface Dashboard {
  windowDays: number;
  stats: Record<string, number>;
  recentClients: ClientListItem[];
  upcomingAppointments: Appointment[];
  upcomingArrivals: Flight[];
  upcomingDepartures: Flight[];
  pendingActions: PendingAction[];
  pendingActionsTotal: number;
}

// Headline figures, each with an optional secondary figure underneath.
const KPIS: { key: string; to: string; icon: LucideIcon; accent: string; sub?: { key: string; to: string } }[] = [
  { key: 'totalClients', to: '/clients', icon: Users, accent: 'bg-brand-50 text-brand-700', sub: { key: 'newEnquiries', to: '/clients?status=ENQUIRY' } },
  { key: 'upcomingAppointments', to: '/appointments', icon: CalendarDays, accent: 'bg-copper-100 text-copper-700', sub: { key: 'confirmedAppointments', to: '/appointments?status=CONFIRMED' } },
  { key: 'upcomingArrivals', to: '/travel', icon: PlaneLanding, accent: 'bg-brand-50 text-brand-600', sub: { key: 'confirmedFlights', to: '/travel' } },
  { key: 'upcomingDepartures', to: '/travel', icon: PlaneTakeoff, accent: 'bg-copper-100 text-copper-700' },
];
// Figures that mean someone has work to do; shown only when non-zero.
const ATTENTION: { key: string; to: string }[] = [
  { key: 'overdueTasks', to: '/pending' },
  { key: 'pendingConfirmations', to: '/appointments?status=PENDING_CONFIRMATION' },
  { key: 'flightsAwaitingConfirmation', to: '/travel?status=BOOKED' },
  { key: 'clientsAwaitingAccommodation', to: '/pending' },
  { key: 'clientsRequiringFollowUp', to: '/communications' },
];

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { can, me } = useAuth();
  const nav = useNavigate();
  const name = useLocalName();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  if (isLoading || !data) return <Spinner />;
  const attention = ATTENTION.map((a) => ({ ...a, v: data.stats[a.key] ?? 0 })).filter((a) => a.v > 0);

  return (
    <>
      <PageHeader
        title={me ? t('dashboard.hello', { name: me.name.split(/\s+/)[0] }) : t('dashboard.title')}
        subtitle={<>{new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())} · {t('dashboard.windowNote', { days: data.windowDays })}</>}
        actions={
          <>
            <form onSubmit={(e) => { e.preventDefault(); nav(`/clients?q=${encodeURIComponent(q)}`); }} className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input className="ps-8 sm:w-72" placeholder={t('common.searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('common.search')} />
            </form>
            {can('clients:write') && <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setCreating(true)}>{t('dashboard.quickRegister')}</Button>}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {KPIS.map(({ key, to, icon: Icon, accent, sub }) => (
          <div key={key} className="card group relative p-4 transition hover:-translate-y-0.5 hover:shadow-md sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <Link to={to} className="text-xs font-medium leading-tight text-slate-500 after:absolute after:inset-0 sm:text-sm">{t(`dashboard.stats.${key}`)}</Link>
              <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg', accent)}><Icon className="h-[18px] w-[18px]" /></span>
            </div>
            <div className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">{data.stats[key] ?? 0}</div>
            {sub && (
              <Link to={sub.to} className="relative z-10 mt-1 inline-block text-xs text-slate-500 hover:text-brand-700 hover:underline">
                <span className="font-semibold text-slate-700">{data.stats[sub.key] ?? 0}</span> {t(`dashboard.stats.${sub.key}`).toLowerCase()}
              </Link>
            )}
          </div>
        ))}
      </div>

      <section aria-label={t('dashboard.needsAttention')} className={cx('mb-6 rounded-card border p-3 sm:p-4', attention.length ? 'border-copper-200 bg-copper-50' : 'border-emerald-200 bg-emerald-50/60')}>
        {attention.length === 0 ? (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><CheckCircle2 className="h-4 w-4" />{t('dashboard.allClear')}</p>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <h2 className="flex shrink-0 items-center gap-2 text-sm font-bold text-copper-800"><AlertTriangle className="h-4 w-4" />{t('dashboard.needsAttention')}</h2>
            <ul className="flex flex-wrap gap-2">
              {attention.map((a) => (
                <li key={a.key}>
                  <Link to={a.to} className="inline-flex items-center gap-2 rounded-full bg-white py-1 pe-2 ps-1 text-sm text-slate-700 shadow-sm ring-1 ring-copper-200 transition hover:ring-copper-500">
                    <span className="grid h-6 min-w-6 place-items-center rounded-full bg-copper-500 px-1.5 text-xs font-bold text-white">{a.v}</span>
                    {t(`dashboard.stats.${a.key}`)}<ChevronRight className="h-3.5 w-3.5 text-slate-400 rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={<>{t('dashboard.pendingActions')} <Badge color={data.pendingActionsTotal ? 'amber' : 'green'}>{data.pendingActionsTotal}</Badge></>} actions={<Link className="text-xs text-brand-700 hover:underline" to="/pending">{t('dashboard.viewAll')}</Link>} bodyClass="p-0">
          {data.pendingActions.length === 0 ? <Empty>{t('task.noPending')}</Empty> : (
            <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-y-auto">
              {data.pendingActions.map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50/70 sm:px-5">
                  <div className="min-w-0">
                    <Link to={`/clients/${p.clientId}`} className="font-medium text-slate-800 hover:underline">{p.client.firstName} {p.client.lastName}</Link>
                    <span className="ms-2 text-xs text-slate-500 ltr">{p.client.reference}</span>
                    <div className="text-slate-600">{t(`enums.pendingType.${p.type}`)}</div>
                  </div>
                  <div className="shrink-0 text-end">
                    <StatusBadge group="severity" value={p.severity} />
                    <div className="mt-0.5 text-xs text-slate-500">{fmtDate(p.dueAt)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t('dashboard.upcomingAppointments')} actions={<Link className="text-xs text-brand-700 hover:underline" to="/appointments">{t('dashboard.viewAll')}</Link>} bodyClass="p-0">
          {data.upcomingAppointments.length === 0 ? <Empty>{t('appointment.none')}</Empty> : (
            <ul className="divide-y divide-slate-100">
              {data.upcomingAppointments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50/70 sm:px-5">
                  <div className="min-w-0">
                    <div className="font-medium">{fmtDateTime(a.startAt)}</div>
                    <div className="truncate text-slate-600">
                      <Link to={`/clients/${a.clientId}`} className="hover:underline">{a.client?.firstName} {a.client?.lastName}</Link> · {a.appointmentType}{a.doctor ? ` · ${a.doctor.name}` : ''}
                    </div>
                  </div>
                  <StatusBadge group="appointmentStatus" value={a.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        {(['upcomingArrivals', 'upcomingDepartures'] as const).map((k) => {
          const list = data[k];
          const Icon = k === 'upcomingArrivals' ? PlaneLanding : PlaneTakeoff;
          return (
            <Card key={k} title={<span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-brand-700" />{t(`dashboard.${k}`)}</span>} bodyClass="p-0">
              {list.length === 0 ? <Empty>{t('common.none')}</Empty> : (
                <ul className="divide-y divide-slate-100">
                  {list.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5">
                      <div className="min-w-0">
                        <div className="font-medium">{fmtDateTime(k === 'upcomingArrivals' ? f.arrivalAt : f.departureAt)}</div>
                        <div className="text-slate-600">
                          <Link to={`/clients/${f.clientId}`} className="hover:underline">{f.client?.firstName} {f.client?.lastName}</Link>
                          <span className="ltr"> · {[f.airline, f.flightNumber].filter(Boolean).join(' ')} {f.departureAirport ?? ''}→{f.arrivalAirport ?? ''}</span>
                        </div>
                      </div>
                      <StatusBadge group="flightStatus" value={f.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}

        <Card title={t('dashboard.recentClients')} actions={<Link className="text-xs text-brand-700 hover:underline" to="/clients">{t('dashboard.viewAll')}</Link>} bodyClass="p-0" className="lg:col-span-2">
          {data.recentClients.length === 0 ? <Empty>{t('client.noClients')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead><tr>
                  <th className="th">{t('client.fields.reference')}</th><th className="th">{t('common.name')}</th>
                  <th className="th hidden md:table-cell">{t('client.fields.residenceCountry')}</th><th className="th hidden md:table-cell">{t('client.fields.preferredLanguage')}</th>
                  <th className="th hidden sm:table-cell">{t('client.fields.registeredAt')}</th><th className="th">{t('common.status')}</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentClients.map((c) => (
                    <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/clients/${c.id}`)}>
                      <td className="td ltr whitespace-nowrap text-slate-500">{c.reference}</td>
                      <td className="td font-medium">{c.firstName} {c.lastName}</td>
                      <td className="td hidden md:table-cell">{name(c.residenceCountry)}</td>
                      <td className="td hidden md:table-cell">{t(`enums.lang.${c.preferredLanguage}`)}</td>
                      <td className="td hidden whitespace-nowrap sm:table-cell">{fmtDate(c.registeredAt)}</td>
                      <td className="td"><StatusBadge group="clientStatus" value={c.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      <ClientFormModal open={creating} onClose={() => setCreating(false)} onSaved={(c) => nav(`/clients/${c.id}`)} />
    </>
  );
}
