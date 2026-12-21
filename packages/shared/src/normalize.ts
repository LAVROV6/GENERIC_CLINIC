/** Lower-cases, strips accents/diacritics (incl. Arabic tashkeel) and collapses whitespace. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ًͯ-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا') // unify alef forms
    .replace(/[-'’`.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeEmail(value?: string | null): string | null {
  return value ? value.trim().toLowerCase() : null;
}

/** Digits only, used for duplicate detection across formatting differences. */
export function normalizePhoneDigits(value?: string | null): string | null {
  if (!value) return null;
  const d = value.replace(/\D/g, '');
  return d.length >= 6 ? d : null;
}
