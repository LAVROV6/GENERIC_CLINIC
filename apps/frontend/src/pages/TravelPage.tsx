import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FLIGHT_STATUSES } from '@ivf/shared';
import { api } from '@/lib/api';
import { fmtDateTime, fmtDay } from '@/lib/format';
import { DriverSheetCard } from '@/features/FeaturePack';
import type { Accommodation, Flight, Transfer } from '@/lib/types';
import { Card, Empty, PageHeader, Select, Spinner, StatusBadge, Tabs } from '@/components/ui';

type Tab = 'driver' | 'flights' | 'accommodation' | 'transfers';
const ClientCell = ({ c }: { c?: { id: string; firstName: string; lastName: string; reference: string } }) =>
  c ? <Link to={`/clients/${c.id}`} className="hover:underline"><span className="font-medium">{c.firstName} {c.lastName}</span> <span className="ltr text-xs text-slate-500">{c.reference}</span></Link> : null;

export function TravelPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>('flights');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [upcoming, setUpcoming] = useState('upcoming');
  // Computed once per filter change: a fresh timestamp each render would change the query key and refetch forever.
  const from = useMemo(() => (upcoming === 'upcoming' ? new Date(Date.now() - 86_400_000).toISOString() : ''), [upcoming]);
  const flights = useQuery({ queryKey: ['travel', 'flights', status, from], queryFn: () => api.get<Flight[]>(`/travel/flights?${new URLSearchParams({ ...(status ? { status } : {}), ...(from ? { from } : {}) })}`), enabled: tab === 'flights' });
  const acc = useQuery({ queryKey: ['travel', 'accommodation'], queryFn: () => api.get<Accommodation[]>('/travel/accommodation'), enabled: tab === 'accommodation' });
  const tr = useQuery({ queryKey: ['travel', 'transfers'], queryFn: () => api.get<Transfer[]>('/travel/transfers'), enabled: tab === 'transfers' });
  return (
    <>
      <PageHeader title={t('travel.title')} subtitle={t('flight.manualNote')} />
      <Tabs tabs={[{ key: 'driver', label: t('driver.title') }, { key: 'flights', label: t('flight.title') }, { key: 'accommodation', label: t('accommodation.title') }, { key: 'transfers', label: t('transfer.title') }]} value={tab} onChange={setTab} />
      {tab === 'driver' && <DriverSheetCard />}
      {tab === 'flights' && (
        <Card bodyClass="p-0" actions={<>
          <Select className="w-44" value={upcoming} onChange={(e) => setUpcoming(e.target.value)}><option value="upcoming">{t('travel.upcomingOnly')}</option><option value="all">{t('common.all')}</option></Select>
          <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} placeholder={`${t('common.status')}: ${t('common.all')}`}>{FLIGHT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.flightStatus.${s}`)}</option>)}</Select>
        </>} title={t('flight.title')}>
          {flights.isLoading ? <Spinner /> : !flights.data?.length ? <Empty>{t('common.noResults')}</Empty> : (
            <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50"><tr><th className="th">{t('common.client')}</th><th className="th">{t('flight.direction')}</th><th className="th">{t('flight.flightNumber')}</th><th className="th">{t('flight.departureAt')}</th><th className="th">{t('flight.arrivalAt')}</th><th className="th">{t('flight.bookingReference')}</th><th className="th">{t('common.status')}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{flights.data.map((f) => (
                <tr key={f.id}>
                  <td className="td"><ClientCell c={f.client} /></td><td className="td">{t(`enums.direction.${f.direction}`)}</td>
                  <td className="td ltr">{[f.airline, f.flightNumber].filter(Boolean).join(' ') || '—'}<div className="text-xs text-slate-500">{f.departureAirport ?? '?'} → {f.arrivalAirport ?? '?'}</div></td>
                  <td className="td whitespace-nowrap">{fmtDateTime(f.departureAt)}</td><td className="td whitespace-nowrap">{fmtDateTime(f.arrivalAt)}</td>
                  <td className="td ltr">{f.bookingReference ?? '—'}</td><td className="td"><StatusBadge group="flightStatus" value={f.status} /></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Card>
      )}
      {tab === 'accommodation' && (
        <Card bodyClass="p-0">
          {acc.isLoading ? <Spinner /> : !acc.data?.length ? <Empty>{t('common.noResults')}</Empty> : (
            <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50"><tr><th className="th">{t('common.client')}</th><th className="th">{t('accommodation.name')}</th><th className="th">{t('accommodation.checkIn')}</th><th className="th">{t('accommodation.checkOut')}</th><th className="th">{t('flight.bookingReference')}</th><th className="th">{t('common.status')}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{acc.data.map((a) => (
                <tr key={a.id}><td className="td"><ClientCell c={a.client} /></td><td className="td">{a.name}</td><td className="td">{fmtDay(a.checkIn)}</td><td className="td">{fmtDay(a.checkOut)}</td><td className="td ltr">{a.bookingReference ?? '—'}</td><td className="td"><StatusBadge group="arrangementStatus" value={a.status} /></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}
      {tab === 'transfers' && (
        <Card bodyClass="p-0">
          {tr.isLoading ? <Spinner /> : !tr.data?.length ? <Empty>{t('common.noResults')}</Empty> : (
            <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50"><tr><th className="th">{t('common.client')}</th><th className="th">{t('transfer.type')}</th><th className="th">{t('transfer.pickupAt')}</th><th className="th">{t('transfer.pickupLocation')}</th><th className="th">{t('transfer.destination')}</th><th className="th">{t('transfer.provider')}</th><th className="th">{t('common.status')}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{tr.data.map((x) => (
                <tr key={x.id}><td className="td"><ClientCell c={x.client} /></td><td className="td">{t(`enums.transferType.${x.type}`)}</td><td className="td whitespace-nowrap">{fmtDateTime(x.pickupAt)}</td><td className="td">{x.pickupLocation ?? '—'}</td><td className="td">{x.destination ?? '—'}</td><td className="td">{x.provider ?? '—'}</td><td className="td"><StatusBadge group="arrangementStatus" value={x.status} /></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}
    </>
  );
}
