import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import fr from './locales/fr';
import en from './locales/en';
import ar from './locales/ar';
import tr from './locales/tr';
import { EXTRA } from './locales/extra';
import { SCANNING } from './locales/scanning';
import type { Language } from '@ivf/shared';

const STORAGE_KEY = 'ivf.lang';
function initialLanguage(): Language {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'fr' || v === 'ar' || v === 'en' || v === 'tr') return v;
  } catch { /* storage unavailable */ }
  return 'fr'; // French is the default interface language
}

export function applyDirection(lang: string) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

type Tree = { [k: string]: unknown };
function merge(base: Tree, extra: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = v && typeof v === 'object' && base[k] && typeof base[k] === 'object' ? merge(base[k] as Tree, v as Tree) : v;
  }
  return out;
}

i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: merge(merge(fr, EXTRA.fr), SCANNING.fr) },
    en: { translation: merge(merge(en, EXTRA.en), SCANNING.en) },
    ar: { translation: merge(merge(ar, EXTRA.ar), SCANNING.ar) },
    tr: { translation: merge(merge(tr, EXTRA.tr), SCANNING.tr) },
  },
  lng: initialLanguage(),
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
  returnNull: false,
});
applyDirection(i18n.language);

export async function setLanguage(lang: Language) {
  await i18n.changeLanguage(lang);
  applyDirection(lang);
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
}

export default i18n;
