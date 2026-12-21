import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, PageHeader } from '@/components/ui';
import { ScanIntro, ScanList, ScanReviewModal, ScanUploader } from '@/features/Scanning';

/** Scan intake: upload scans of patient forms, passports and medical documents, then review what was read. */
export function ScanPage() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [queue, setQueue] = useState<string[]>(() => (params.get('id') ? [params.get('id')!] : []));
  const open = queue[0];
  const next = () => { setQueue(queue.slice(1)); if (params.has('id')) setParams({}, { replace: true }); };

  return (
    <>
      <PageHeader title={t('scan.title')} subtitle={t('scan.subtitle')} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title={t('scan.upload')} className="lg:col-span-3">
          <div className="space-y-4">
            <ScanIntro />
            {/* Uploading several files queues their reviews one after another. */}
            <ScanUploader onUploaded={(s) => setQueue((q) => [...q, ...s.map((x) => x.id)])} />
          </div>
        </Card>
        <Card title={t('scan.waiting')} className="lg:col-span-2" bodyClass="p-0">
          <ScanList onOpen={(id) => setQueue([id])} emptyText={t('scan.noneWaiting')} />
        </Card>
      </div>
      {open && <ScanReviewModal key={open} scanId={open} onClose={next} onApplied={(clientId) => queue.length <= 1 && nav(`/clients/${clientId}`)} />}
    </>
  );
}
