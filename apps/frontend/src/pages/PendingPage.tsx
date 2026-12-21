import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientData } from '@/lib/refresh';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { PendingAction, Task } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { Badge, Button, Card, Checkbox, Empty, PageHeader, Select, Spinner, StatusBadge, cx, useNotify } from '@/components/ui';
import { TaskForm } from '@/features/forms';

export function PendingPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const notify = useNotify();
  const [type, setType] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [mine, setMine] = useState(false);
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const pending = useQuery({ queryKey: ['pending', 'all'], queryFn: () => api.get<PendingAction[]>('/tasks/pending-actions') });
  const tasks = useQuery({ queryKey: ['tasks', showDone, mine], queryFn: () => api.get<Task[]>(`/tasks?${showDone ? '' : 'status=OPEN'}${mine ? '&mine=true' : ''}`) });
  const toggle = useMutation({
    mutationFn: (x: Task) => api.patch(`/tasks/${x.id}`, { status: x.status === 'DONE' ? 'OPEN' : 'DONE' }),
    onSuccess: () => { notify.ok(); refreshClientData(qc); },
    onError: notify.error,
  });
  const actions = (pending.data ?? []).filter((p) => (type ? p.type === type : p.type !== 'upcoming_appointment'));
  const types = Array.from(new Set((pending.data ?? []).map((p) => p.type)));
  const now = Date.now();
  const overdue = (tasks.data ?? []).filter((x) => x.status === 'OPEN' && x.dueDate && new Date(x.dueDate).getTime() < now);
  const rest = (tasks.data ?? []).filter((x) => !overdue.includes(x));

  const TaskRow = ({ x }: { x: Task }) => {
    const late = overdue.includes(x);
    return (
      <li className={cx('flex items-start justify-between gap-3 px-4 py-2.5 text-sm', late && 'bg-red-50/60')}>
        <div className="min-w-0">
          <div className={x.status === 'DONE' ? 'text-slate-400 line-through' : 'font-medium'}>{x.title}</div>
          <div className="text-xs text-slate-500">
            {x.client && <Link to={`/clients/${x.client.id}`} className="hover:underline">{x.client.firstName} {x.client.lastName} · </Link>}
            {fmtDateTime(x.dueDate)} · {x.assignedTo?.name ?? '—'}
          </div>
          {x.notes && <div className="text-xs text-slate-600">{x.notes}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {late && <Badge color="red">{t('task.overdue')}</Badge>}
          <StatusBadge group="taskPriority" value={x.priority} />
          {can('tasks:write') && <Button size="sm" variant="ghost" onClick={() => toggle.mutate(x)}>{x.status === 'DONE' ? t('task.reopen') : t('task.markDone')}</Button>}
          {can('tasks:write') && <Button size="sm" variant="ghost" onClick={() => setEditing(x)}>{t('common.edit')}</Button>}
        </div>
      </li>
    );
  };

  return (
    <>
      <PageHeader title={t('nav.pending')} actions={can('tasks:write') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>{t('task.new')}</Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t('task.automatic')} <Badge color={actions.length ? 'amber' : 'green'}>{actions.length}</Badge></>} bodyClass="p-0"
          actions={<Select className="w-56" value={type} onChange={(e) => setType(e.target.value)} placeholder={t('common.all')}>{types.map((x) => <option key={x} value={x}>{t(`enums.pendingType.${x}`)}</option>)}</Select>}>
          <p className="px-4 pt-3 text-xs text-slate-500">{t('task.autoNote')}</p>
          {pending.isLoading ? <Spinner /> : actions.length === 0 ? <Empty>{t('task.noPending')}</Empty> : (
            <ul className="divide-y divide-slate-100">
              {actions.map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <div>
                    <Link to={`/clients/${p.clientId}`} className="font-medium hover:underline">{p.client.firstName} {p.client.lastName}</Link> <span className="ltr text-xs text-slate-500">{p.client.reference}</span>
                    <div className="text-slate-600">{t(`enums.pendingType.${p.type}`)}{Array.isArray(p.meta?.categories) && `: ${(p.meta!.categories as string[]).map((c) => t(`enums.docCategory.${c}`)).join(', ')}`}</div>
                  </div>
                  <div className="text-end"><StatusBadge group="severity" value={p.severity} /><div className="text-xs text-slate-500">{fmtDate(p.dueAt)}</div></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('task.manual')} bodyClass="p-0" actions={<><Checkbox label={t('task.mine')} checked={mine} onChange={setMine} /><Checkbox label={t('enums.taskStatus.DONE')} checked={showDone} onChange={setShowDone} /></>}>
          {tasks.isLoading ? <Spinner /> : !tasks.data?.length ? <Empty>{t('task.none')}</Empty> : (
            <>
              {overdue.length > 0 && <div className="border-b border-red-200 bg-red-50 px-4 py-1.5 text-xs font-semibold uppercase text-red-700">{t('task.overdue')} ({overdue.length})</div>}
              <ul className="divide-y divide-slate-100">{[...overdue, ...rest].map((x) => <TaskRow key={x.id} x={x} />)}</ul>
            </>
          )}
        </Card>
      </div>
      {editing !== undefined && <TaskForm record={editing ?? undefined} onClose={() => setEditing(undefined)} />}
    </>
  );
}
