import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { useTranslation } from 'react-i18next';
import { REGIONS, regionFor } from '@ivf/shared';
import { useCountries, useLocalName } from '@/hooks/useRefData';
import { Input, Select } from './ui';

/**
 * International phone input: dialling-code selector + national number.
 * Emits "+<code> <number>" (or the raw value if it already starts with "+").
 */
export function PhoneInput({ value, onChange, defaultIso2, id }: { value: string | null | undefined; onChange: (v: string) => void; defaultIso2?: string; id?: string }) {
  const { t } = useTranslation();
  const { data: countries = [] } = useCountries();
  const name = useLocalName();
  const parsed = useMemo(() => (value ? parsePhoneNumberFromString(value) : undefined), [value]);
  const [iso, setIso] = useState<string>(parsed?.country ?? defaultIso2 ?? 'FR');
  const [num, setNum] = useState<string>(parsed ? parsed.nationalNumber : value?.replace(/^\+\d+\s*/, '') ?? '');

  // Value we last sent up. When the parent echoes it back, leave the box alone so the user's
  // spacing, leading 0 and cursor position survive; only re-sync on genuinely external changes.
  const emitted = useRef<string | null | undefined>(value);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    if (!value) { setNum(''); return; }
    const p = parsePhoneNumberFromString(value);
    if (p) { if (p.country) setIso(p.country); setNum(p.nationalNumber); }
  }, [value]);
  useEffect(() => { if (!value && defaultIso2) setIso(defaultIso2); }, [defaultIso2, value]);

  const dial = countries.find((c) => c.iso2 === iso)?.dialCode ?? '';
  const emit = (code: string, n: string) => {
    const clean = n.trim();
    const out = !clean ? '' : clean.startsWith('+') ? clean : `${code} ${clean.replace(/^0+/, '')}`;
    emitted.current = out;
    onChange(out);
  };
  // Grouped by region; option text starts with the country name so typing "Mor" on the focused list jumps to Morocco.
  const groups = useMemo(() => {
    const sorted = [...countries].sort((a, b) => name(a).localeCompare(name(b)));
    return REGIONS.map((r) => ({ r, items: sorted.filter((c) => regionFor(c.iso2) === r) }));
  }, [countries, name]);
  return (
    <div className="flex gap-2 ltr" dir="ltr">
      <Select className="w-32 shrink-0 sm:w-48" value={iso} aria-label="country code" onChange={(e) => { setIso(e.target.value); emit(countries.find((c) => c.iso2 === e.target.value)?.dialCode ?? '', num); }}>
        {groups.map(({ r, items }) => (
          <optgroup key={r} label={t(`regions.${r}`)}>
            {items.map((c) => <option key={c.iso2} value={c.iso2}>{name(c)} {c.dialCode}</option>)}
          </optgroup>
        ))}
      </Select>
      <Input id={id} type="tel" inputMode="tel" autoComplete="off" value={num} placeholder="6 12 34 56 78" onChange={(e) => { setNum(e.target.value); emit(dial, e.target.value); }} />
    </div>
  );
}
