import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TREATMENT_STATUSES } from '@ivf/shared';
import { api } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import type { ClientRef, ClientTreatment } from '@/lib/types';
import { useLocalName, useTreatmentTypes } from '@/hooks/useRefData';
import { Card, Empty, PageHeader, Select, Spinner, StatusBadge } from '@/components/ui';

export function TreatmentsPage() {
  const { t } = useTranslation();
  const name = useLocalName();
  const { data: types = [] } = useTreatmentTypes(false);
  const [typeId, setTypeId] = useState('');
  const [status, setStatus] = useState('');
  const qs = new URLSearchParams({ ...(typeId ? { treatmentTypeId: typeId } : {}), ...(status ? { status } : {}) }).toString();
  const { data, isLoading } = useQuery({ queryKey: ['treatments', qs], queryFn: () => api.get<(ClientTreatment & { client: ClientRef })[]>(`/treatments?${qs}`) });
  const counts = types.map((tt) => ({ tt, n: data?.filter((d) => d.treatmentTypeId === tt.id).length ?? 0 }));
  return (
    <>
      <PageHeader title={t('nav.treatments')} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {counts.map(({ tt, n }) => (
          <button key={tt.id} type="button" onClick={() => setTypeId(typeId === tt.id ? '' : tt.id)} className={`card p-3 text-start ${typeId === tt.id ? 'border-brand-500 ring-1 ring-brand-500' : ''} ${!tt.isActive ? 'opacity-50' : ''}`}>
            <div className="text-xl font-semibold">{n}</div><div className="text-xs text-slate-600">{name(tt)}</div>
          </button>
        ))}
      </div>
      <Card bodyClass="p-0" actions={<Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} placeholder={`${t('common.status')}: ${t('common.all')}`}>{TREATMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.treatmentStatus.${s}`)}</option>)}</Select>} title={t('nav.treatments')}>
        {isLoading ? <Spinner /> : !data?.length ? <Empty>{t('common.noResults')}</Empty> : (
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50"><tr><th className="th">{t('common.client')}</th><th className="th">{t('appointment.treatment')}</th><th className="th">{t('common.status')}</th><th className="th">{t('common.date')}</th><th className="th">{t('common.notes')}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{data.map((d) => (
              <tr key={d.id}>
                <td className="td"><Link to={`/clients/${d.client.id}`} className="font-medium hover:underline">{d.client.firstName} {d.client.lastName}</Link> <span className="ltr text-xs text-slate-500">{d.client.reference}</span></td>
                <td className="td">{name(d.treatmentType)}</td><td className="td"><StatusBadge group="treatmentStatus" value={d.status} /></td><td className="td">{fmtDay(d.plannedDate)}</td><td className="td">{d.notes ?? '—'}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
