import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import type { ClientListItem, Paged } from '@/lib/types';
import { Input } from './ui';

/** Type-ahead client search used where a form is not opened from a client profile. */
export function ClientPicker({ value, onChange }: { value: string | null; onChange: (id: string | null, label?: string) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [label, setLabel] = useState('');
  useEffect(() => { const h = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(h); }, [q]);
  const { data } = useQuery({
    queryKey: ['client-picker', debounced],
    queryFn: () => api.get<Paged<ClientListItem>>(`/clients?pageSize=8&q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
  });
  if (value && label) {
    return (
      <div className="flex items-center justify-between rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
        <span>{label}</span>
        <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => { onChange(null); setLabel(''); }}>{t('common.clear')}</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.searchPlaceholder')} aria-label={t('common.client')} />
      {debounced.length >= 2 && data && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-md border border-slate-200 bg-white shadow-lg">
          {data.items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{t('common.noResults')}</li>}
          {data.items.map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => { const l = `${c.firstName} ${c.lastName} · ${c.reference}`; setLabel(l); onChange(c.id, l); }}>
                <span className="font-medium">{c.firstName} {c.lastName}</span> <span className="text-slate-500 ltr">{c.reference}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
