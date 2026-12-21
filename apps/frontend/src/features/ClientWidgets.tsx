import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { Check, Circle, AlertTriangle } from 'lucide-react';
import { JOURNEY_STAGES } from '@ivf/shared';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { ClientDetail, Readiness } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { Badge, Button, Card, Field, Input, Modal, cx, useNotify } from '@/components/ui';

/** Visual travel readiness (logistics only — explicitly not clinical clearance). */
export function ReadinessCard({ readiness }: { readiness: Readiness }) {
  const { t } = useTranslation();
  const color = readiness.level === 'READY' ? 'bg-emerald-500' : readiness.level === 'ALMOST_READY' ? 'bg-amber-500' : 'bg-red-500';
  return (
    <Card title={t('readiness.title')} actions={<Badge color={readiness.level === 'READY' ? 'green' : readiness.level === 'ALMOST_READY' ? 'amber' : 'red'}>{t(`enums.readinessLevel.${readiness.level}`)}</Badge>}>
      <div className="flex items-center gap-3">
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={readiness.percentage} aria-valuemin={0} aria-valuemax={100}>
          <div className={cx('h-full rounded-full', color)} style={{ width: `${readiness.percentage}%` }} />
        </div>
        <span className="w-12 text-end text-sm font-semibold">{readiness.percentage}%</span>
      </div>
      <ul className="mt-3 space-y-1.5 text-sm">
        {readiness.items.map((i, idx) => (
          <li key={idx} className="flex items-center gap-2">
            {i.met ? <Check className="h-4 w-4 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
            <span className={i.met ? 'text-slate-600' : 'font-medium text-slate-800'}>
              {t(`enums.readinessItem.${i.key}`, { category: i.category ? t(`enums.docCategory.${i.category}`) : '' })}
            </span>
          </li>
        ))}
        {readiness.items.length === 0 && <li className="text-slate-500">{t('readiness.allMet')}</li>}
      </ul>
      <p className="mt-3 text-xs text-slate-500">{t('readiness.note')}</p>
    </Card>
  );
}

/** 13-stage journey tracker; any stage can be set manually (no forced sequence). */
export function JourneyTracker({ client }: { client: ClientDetail }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const notify = useNotify();
  const [target, setTarget] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const idx = JOURNEY_STAGES.indexOf(client.journeyStage as never);
  const stopped = client.status === 'CANCELLED' || client.status === 'ON_HOLD';
  const m = useMutation({
    mutationFn: () => api.post(`/clients/${client.id}/journey`, { stage: target, note }),
    onSuccess: () => { notify.ok(); setTarget(null); setNote(''); refreshClientData(qc); },
    onError: notify.error,
  });
  return (
    <Card title={t('journey.title')} actions={stopped && <Badge color={client.status === 'CANCELLED' ? 'red' : 'amber'}>{t(`enums.clientStatus.${client.status}`)}</Badge>}>
      <ol className="flex flex-wrap gap-y-3">
        {JOURNEY_STAGES.map((s, i) => {
          const done = i < idx;
          const current = i === idx;
          return (
            <li key={s} className="flex items-center">
              <button
                type="button"
                disabled={!can('clients:write')}
                onClick={() => setTarget(s)}
                title={t('journey.update')}
                className={cx(
                  'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:cursor-default',
                  current ? (stopped ? 'border-slate-400 bg-slate-200 text-slate-700' : 'border-brand-700 bg-brand-700 text-white') : done ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50',
                )}
              >
                {done ? <Check className="h-3 w-3" /> : <Circle className={cx('h-3 w-3', current && 'fill-current')} />}
                <span>{i + 1}. {t(`enums.journey.${s}`)}</span>
              </button>
              {i < JOURNEY_STAGES.length - 1 && <span className="mx-1 h-px w-3 bg-slate-300" aria-hidden />}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-slate-500">{t('journey.exceptionNote')}</p>
      {client.journeyEvents.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-slate-600">{t('appointment.history')}</summary>
          <ul className="mt-2 space-y-1">
            {client.journeyEvents.slice(0, 15).map((e) => (
              <li key={e.id} className="text-slate-600">
                <span className="text-slate-400">{fmtDateTime(e.createdAt)}</span> · {e.changedBy?.name ?? '—'} · {e.fromStage ? `${t(`enums.journey.${e.fromStage}`)} → ` : ''}<b>{t(`enums.journey.${e.toStage}`)}</b>{e.note ? ` — ${e.note}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Modal open={!!target} onClose={() => setTarget(null)} title={t('journey.update')}
        footer={<><Button onClick={() => setTarget(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>{t('common.confirm')}</Button></>}>
        <p className="mb-3 text-sm">{target && <b>{t(`enums.journey.${target}`)}</b>}</p>
        <Field label={t('journey.note')}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </Card>
  );
}
