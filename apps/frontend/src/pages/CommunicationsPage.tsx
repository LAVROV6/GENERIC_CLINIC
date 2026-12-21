import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { COMMUNICATION_CHANNELS } from '@ivf/shared';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { Communication } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { Badge, Button, Card, Empty, PageHeader, Select, Spinner, Tabs, useNotify } from '@/components/ui';

export function CommunicationsPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const notify = useNotify();
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const [channel, setChannel] = useState('');
  const qs = new URLSearchParams({ ...(tab === 'open' ? { followUp: 'open' } : {}), ...(channel ? { channel } : {}) }).toString();
  const { data, isLoading } = useQuery({ queryKey: ['communications', qs], queryFn: () => api.get<Communication[]>(`/communications?${qs}`) });
  const done = useMutation({
    mutationFn: (m: Communication) => api.patch(`/clients/${m.clientId}/communications/${m.id}`, { followUpDone: true }),
    onSuccess: () => { notify.ok(); refreshClientData(qc); },
    onError: notify.error,
  });
  return (
    <>
      <PageHeader title={t('comm.title')} subtitle={t('comm.templateNote')} />
      <Tabs tabs={[{ key: 'open', label: t('comm.openFollowUps') }, { key: 'all', label: t('comm.all') }]} value={tab} onChange={setTab} />
      <Card bodyClass="p-0" title={tab === 'open' ? t('comm.openFollowUps') : t('comm.all')}
        actions={<Select className="w-44" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder={`${t('comm.channel')}: ${t('common.all')}`}>{COMMUNICATION_CHANNELS.map((c) => <option key={c} value={c}>{t(`enums.channel.${c}`)}</option>)}</Select>}>
        {isLoading ? <Spinner /> : !data?.length ? <Empty>{t('comm.none')}</Empty> : (
          <ul className="divide-y divide-slate-100">
            {data.map((m) => {
              const late = m.nextFollowUpAt && new Date(m.nextFollowUpAt) < new Date() && !m.followUpDoneAt;
              return (
                <li key={m.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {m.client && <Link to={`/clients/${m.clientId}`} className="text-sm font-medium text-slate-800 hover:underline">{m.client.firstName} {m.client.lastName}</Link>}
                    <span>{fmtDateTime(m.occurredAt)}</span>{m.inbound && <Badge color="green">{t('waApi.inbound')}</Badge>}<Badge color="blue">{t(`enums.channel.${m.channel}`)}</Badge><Badge>{t(`enums.msgCategory.${m.category}`)}</Badge>
                    {m.followUpRequired && !m.followUpDoneAt && <Badge color={late ? 'red' : 'amber'}>{t('comm.nextFollowUpAt')}: {fmtDate(m.nextFollowUpAt)}</Badge>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{m.summary}</p>
                  {can('communications:write') && m.followUpRequired && !m.followUpDoneAt && <Button size="sm" className="mt-1" onClick={() => done.mutate(m)}>{t('comm.followUpDone')}</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
