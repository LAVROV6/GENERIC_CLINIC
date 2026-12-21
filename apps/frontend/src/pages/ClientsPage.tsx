import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { UserPlus, FileSpreadsheet, FileArchive, Search, SlidersHorizontal, ChevronRight } from 'lucide-react';
import { CLIENT_STATUSES, JOURNEY_STAGES, LANGUAGES } from '@ivf/shared';
import { api, downloadFile } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { ClientListItem, Paged } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useLocalName, useTreatmentTypes } from '@/hooks/useRefData';
import { Badge, Button, Card, Checkbox, Empty, Input, PageHeader, Select, Spinner, StatusBadge, cx, useNotify } from '@/components/ui';
import { CountrySelect } from '@/components/CountrySelect';
import { ClientFormModal } from '@/features/ClientForm';

export function ClientsPage() {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const notify = useNotify();
  const { can } = useAuth();
  const name = useLocalName();
  const { data: treatments = [] } = useTreatmentTypes(false);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false); // phones only: filters fold away

  const filters = {
    q: params.get('q') ?? '', status: params.get('status') ?? '', stage: params.get('stage') ?? '', language: params.get('language') ?? '',
    countryId: params.get('countryId') ?? '', treatmentTypeId: params.get('treatmentTypeId') ?? '', archived: params.get('archived') ?? 'false',
    page: Number(params.get('page') ?? 1),
  };
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  useEffect(() => { const h = setTimeout(() => q !== filters.q && setFilter('q', q), 300); return () => clearTimeout(h); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const qs = useMemo(() => {
    const s = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v !== '' && s.set(k, String(v)));
    s.set('pageSize', '25');
    return s.toString();
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, isLoading } = useQuery({ queryKey: ['clients', qs], queryFn: () => api.get<Paged<ClientListItem>>(`/clients?${qs}`), placeholderData: keepPreviousData });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const allOnPage = data?.items.every((c) => selected.has(c.id)) ?? false;
  const activeFilters = (['status', 'stage', 'language', 'countryId', 'treatmentTypeId'] as const).filter((k) => filters[k]).length + (filters.archived === 'true' ? 1 : 0);

  const exportExcel = async (useSelection: boolean) => {
    setBusy('excel');
    try {
      const { page: _p, ...f } = filters;
      const cleaned = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
      await downloadFile('POST', '/reports/excel', useSelection ? { clientIds: [...selected], language: i18n.language } : { filters: cleaned, language: i18n.language });
    } catch (e) { notify.error(e); } finally { setBusy(null); }
  };
  const exportPdfZip = async () => {
    setBusy('pdf');
    try { await downloadFile('POST', '/reports/pdf/bulk', { clientIds: [...selected], language: i18n.language, template: 'itinerary' }); }
    catch (e) { notify.error(e); } finally { setBusy(null); }
  };

  return (
    <>
      <PageHeader
        title={t('client.title')}
        subtitle={data ? t('client.count', { count: data.total }) : undefined}
        actions={can('clients:write') && <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setCreating(true)}>{t('client.new')}</Button>}
      />
      <Card className="mb-4" bodyClass="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex gap-2 sm:col-span-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input className="ps-8" placeholder={t('common.searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('common.search')} />
          </div>
          <Button className="sm:hidden" icon={<SlidersHorizontal className="h-4 w-4" />} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            {activeFilters > 0 && <Badge color="blue">{activeFilters}</Badge>}
            <span className="sr-only">{t('common.filter')}</span>
          </Button>
        </div>
        <div className={cx('contents', !showFilters && 'max-sm:hidden')}>
        <Select value={filters.status} onChange={(e) => setFilter('status', e.target.value)} placeholder={`${t('common.status')}: ${t('common.all')}`} aria-label={t('common.status')}>
          {CLIENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.clientStatus.${s}`)}</option>)}
        </Select>
        <Select value={filters.stage} onChange={(e) => setFilter('stage', e.target.value)} placeholder={`${t('client.fields.journeyStage')}: ${t('common.all')}`} aria-label={t('client.fields.journeyStage')}>
          {JOURNEY_STAGES.map((s) => <option key={s} value={s}>{t(`enums.journey.${s}`)}</option>)}
        </Select>
        <Select value={filters.language} onChange={(e) => setFilter('language', e.target.value)} placeholder={`${t('common.language')}: ${t('common.all')}`} aria-label={t('common.language')}>
          {LANGUAGES.map((l) => <option key={l} value={l}>{t(`enums.lang.${l}`)}</option>)}
        </Select>
        <Select value={filters.treatmentTypeId} onChange={(e) => setFilter('treatmentTypeId', e.target.value)} placeholder={`${t('client.fields.treatment')}: ${t('common.all')}`} aria-label={t('client.fields.treatment')}>
          {treatments.map((tt) => <option key={tt.id} value={tt.id}>{name(tt)}</option>)}
        </Select>
        <div className="sm:col-span-2"><CountrySelect value={filters.countryId} onChange={(v) => setFilter('countryId', v ?? '')} /></div>
        <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
          <Checkbox label={t('common.showArchived')} checked={filters.archived === 'true'} onChange={(v) => setFilter('archived', v ? 'true' : '')} />
          <div className="flex flex-wrap gap-2">
            {can('reports:export') && selected.size > 0 && (
              <>
                <span className="self-center text-xs text-slate-500">{t('common.selected', { count: selected.size })}</span>
                <Button size="sm" icon={<FileArchive className="h-4 w-4" />} loading={busy === 'pdf'} onClick={exportPdfZip}>{t('reports.selected')}</Button>
                <Button size="sm" icon={<FileSpreadsheet className="h-4 w-4" />} loading={busy === 'excel'} onClick={() => exportExcel(true)}>{t('reports.exportSelected')}</Button>
              </>
            )}
            {can('reports:export') && <Button size="sm" icon={<FileSpreadsheet className="h-4 w-4" />} loading={busy === 'excel'} onClick={() => exportExcel(false)}>{t('reports.exportFiltered')}</Button>}
          </div>
        </div>
        </div>
      </Card>

      <Card bodyClass="p-0">
        {isLoading ? <Spinner /> : !data?.items.length ? <Empty>{t('common.noResults')}</Empty> : (
          <>
          <ul className="divide-y divide-slate-100 sm:hidden">
            {data.items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => nav(`/clients/${c.id}`)} className="flex w-full items-center gap-3 px-4 py-3 text-start active:bg-slate-50">
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">{c.firstName[0]}{c.lastName[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-slate-900">{c.firstName} {c.lastName}</span>
                      <StatusBadge group="clientStatus" value={c.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500"><span className="ltr">{c.reference}</span> · {t(`enums.journey.${c.journeyStage}`)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 rtl:rotate-180" />
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th w-8">
                    <input type="checkbox" aria-label={t('common.all')} checked={allOnPage} onChange={() => {
                      const n = new Set(selected);
                      data.items.forEach((c) => (allOnPage ? n.delete(c.id) : n.add(c.id)));
                      setSelected(n);
                    }} />
                  </th>
                  <th className="th">{t('client.fields.reference')}</th>
                  <th className="th">{t('common.name')}</th>
                  <th className="th">{t('client.fields.residenceCountry')}</th>
                  <th className="th">{t('client.fields.preferredLanguage')}</th>
                  <th className="th">{t('client.fields.treatment')}</th>
                  <th className="th">{t('client.fields.journeyStage')}</th>
                  <th className="th">{t('common.status')}</th>
                  <th className="th">{t('client.fields.registeredAt')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/clients/${c.id}`)}>
                    <td className="td" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={c.reference} checked={selected.has(c.id)} onChange={() => {
                        const n = new Set(selected); n.has(c.id) ? n.delete(c.id) : n.add(c.id); setSelected(n);
                      }} />
                    </td>
                    <td className="td ltr whitespace-nowrap text-slate-500">{c.reference}</td>
                    <td className="td whitespace-nowrap font-medium text-slate-900">{c.firstName} {c.lastName}{c.archivedAt && <span className="ms-2 text-xs text-slate-400">({t('common.archived')})</span>}</td>
                    <td className="td">{name(c.residenceCountry)}</td>
                    <td className="td">{t(`enums.lang.${c.preferredLanguage}`)}</td>
                    <td className="td">{c.treatments.map((x) => name(x.treatmentType)).join(', ') || '—'}</td>
                    <td className="td whitespace-nowrap">{t(`enums.journey.${c.journeyStage}`)}</td>
                    <td className="td"><StatusBadge group="clientStatus" value={c.status} /></td>
                    <td className="td whitespace-nowrap">{fmtDate(c.registeredAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {data && pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm">
            <span className="text-slate-500">{t('common.page', { page: filters.page, pages })}</span>
            <div className="flex gap-2">
              <Button size="sm" disabled={filters.page <= 1} onClick={() => setFilter('page', String(filters.page - 1))}>{t('common.previous')}</Button>
              <Button size="sm" disabled={filters.page >= pages} onClick={() => setFilter('page', String(filters.page + 1))}>{t('common.next')}</Button>
            </div>
          </div>
        )}
      </Card>
      <ClientFormModal open={creating} onClose={() => setCreating(false)} onSaved={(c) => nav(`/clients/${c.id}`)} />
    </>
  );
}
