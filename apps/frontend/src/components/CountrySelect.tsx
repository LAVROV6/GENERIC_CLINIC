import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { REGIONS, regionFor } from '@ivf/shared';
import { useCountries, useLocalName } from '@/hooks/useRefData';
import { Input, Select } from './ui';

/**
 * Searchable country selector: type to filter (any language), then pick.
 * Countries are grouped by geographic region.
 */
export function CountrySelect({ value, onChange, id }: { value: string | null | undefined; onChange: (id: string | null) => void; id?: string }) {
  const { t, i18n } = useTranslation();
  const { data: countries = [] } = useCountries();
  const name = useLocalName();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    const match = (c: (typeof countries)[number]) =>
      !needle || [c.nameFr, c.nameEn, c.nameAr, c.iso2].some((n) => n.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').includes(needle));
    const sorted = countries.filter(match).sort((a, b) => name(a).localeCompare(name(b), i18n.language));
    return REGIONS.map((r) => ({ g: r, label: t(`regions.${r}`), items: sorted.filter((c) => regionFor(c.iso2) === r) })).filter((x) => x.items.length);
  }, [countries, q, i18n.language, name, t]);
  const selected = countries.find((c) => c.id === value);
  return (
    <div className="flex gap-2">
      <Input className="w-28 shrink-0" placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('common.search')} />
      <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} placeholder={t('common.select')}>
        {selected && !groups.some((g) => g.items.some((c) => c.id === selected.id)) && <option value={selected.id}>{name(selected)}</option>}
        {groups.map((g) => (
          <optgroup key={g.g} label={g.label}>
            {g.items.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
          </optgroup>
        ))}
      </Select>
    </div>
  );
}
