import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Eye, FileDown, Lock } from 'lucide-react';
import { DOCUMENT_CATEGORIES, DOCUMENT_STATUSES } from '@ivf/shared';
import { api, downloadFile, openFile } from '@/lib/api';
import { fmtDateTime, fmtSize } from '@/lib/format';
import type { DocumentRow } from '@/lib/types';
import { Button, Card, Empty, PageHeader, Select, Spinner, StatusBadge, useNotify } from '@/components/ui';

export function DocumentsPage() {
  const { t } = useTranslation();
  const notify = useNotify();
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const qs = new URLSearchParams({ ...(category ? { category } : {}), ...(status ? { status } : {}) }).toString();
  const { data, isLoading } = useQuery({ queryKey: ['documents', qs], queryFn: () => api.get<DocumentRow[]>(`/documents?${qs}`) });
  return (
    <>
      <PageHeader title={t('document.title')} subtitle={t('document.allowed', { mb: 15 })} />
      <Card bodyClass="p-0" title={t('document.title')} actions={<>
        <Select className="w-52" value={category} onChange={(e) => setCategory(e.target.value)} placeholder={`${t('document.category')}: ${t('common.all')}`}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`enums.docCategory.${c}`)}</option>)}</Select>
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} placeholder={`${t('common.status')}: ${t('common.all')}`}>{DOCUMENT_STATUSES.map((s) => <option key={s} value={s}>{t(`enums.docStatus.${s}`)}</option>)}</Select>
      </>}>
        {isLoading ? <Spinner /> : !data?.length ? <Empty>{t('document.none')}</Empty> : (
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50"><tr><th className="th">{t('common.client')}</th><th className="th">{t('document.category')}</th><th className="th">{t('document.file')}</th><th className="th">{t('common.status')}</th><th className="th">{t('document.uploadedAt')}</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">{data.map((d) => (
              <tr key={d.id}>
                <td className="td">{d.client && <Link to={`/clients/${d.client.id}`} className="font-medium hover:underline">{d.client.firstName} {d.client.lastName}</Link>}</td>
                <td className="td">{t(`enums.docCategory.${d.category}`)}{d.isConfidential && <Lock className="ms-1 inline h-3.5 w-3.5 text-red-600" />}</td>
                <td className="td"><span className="ltr">{d.originalName}</span><div className="text-xs text-slate-500">{fmtSize(d.sizeBytes)}</div></td>
                <td className="td"><StatusBadge group="docStatus" value={d.status} /></td>
                <td className="td whitespace-nowrap">{fmtDateTime(d.createdAt)}<div className="text-xs text-slate-500">{d.uploadedBy?.name}</div></td>
                <td className="td whitespace-nowrap text-end">
                  <Button size="sm" variant="ghost" icon={<Eye className="h-4 w-4" />} onClick={() => openFile(`/documents/${d.id}/download?inline=1`).catch(notify.error)}>{t('document.preview')}</Button>
                  <Button size="sm" variant="ghost" icon={<FileDown className="h-4 w-4" />} onClick={() => downloadFile('GET', `/documents/${d.id}/download`).catch(notify.error)}>{t('common.download')}</Button>
                </td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
