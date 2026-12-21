import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import type { Country, Doctor, Location, Staff, Template, TreatmentType } from '@/lib/types';

const long = { staleTime: 10 * 60_000 };
export const useCountries = () => useQuery({ queryKey: ['countries'], queryFn: () => api.get<Country[]>('/settings/countries'), ...long });
export const useTreatmentTypes = (activeOnly = true) =>
  useQuery({ queryKey: ['treatment-types', activeOnly], queryFn: () => api.get<TreatmentType[]>(`/settings/treatment-types${activeOnly ? '?active=true' : ''}`), ...long });
export const useDoctors = (activeOnly = true) => useQuery({ queryKey: ['doctors', activeOnly], queryFn: () => api.get<Doctor[]>(`/settings/doctors${activeOnly ? '?active=true' : ''}`), ...long });
export const useLocations = (activeOnly = true) => useQuery({ queryKey: ['locations', activeOnly], queryFn: () => api.get<Location[]>(`/settings/locations${activeOnly ? '?active=true' : ''}`), ...long });
export const useStaff = () => useQuery({ queryKey: ['staff'], queryFn: () => api.get<Staff[]>('/users/staff'), ...long });
export const useTemplates = () => useQuery({ queryKey: ['templates'], queryFn: () => api.get<Template[]>('/settings/templates?active=true'), ...long });

/** Picks the right translated name for countries / treatment types. */
const trCountries = new Intl.DisplayNames(['tr'], { type: 'region' });

export function useLocalName() {
  const { i18n } = useTranslation();
  return (x?: { nameFr: string; nameEn: string; nameAr: string; iso2?: string } | null) => {
    if (!x) return '—';
    if (i18n.language === 'tr') {
      // No Turkish names in the reference data: countries come from the browser, the rest falls back to English.
      if (x.iso2) { try { return trCountries.of(x.iso2) ?? x.nameEn; } catch { return x.nameEn; } }
      return x.nameEn;
    }
    return i18n.language === 'ar' ? x.nameAr : i18n.language === 'en' ? x.nameEn : x.nameFr;
  };
}
