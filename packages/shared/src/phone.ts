import { parsePhoneNumberFromString } from 'libphonenumber-js';

/** True when the value is a valid international number (must start with +country code). */
export function isValidPhone(value: string): boolean {
  const p = parsePhoneNumberFromString(value);
  return !!p && p.isValid();
}

/** Returns the E.164 form (+33612345678) or null when not parseable. */
export function toE164(value?: string | null): string | null {
  if (!value) return null;
  const p = parsePhoneNumberFromString(value);
  return p && p.isValid() ? p.number : null;
}

/** WhatsApp click-to-chat link (wa.me requires digits only). */
export function whatsappLink(value?: string | null, text?: string): string | null {
  const e164 = toE164(value);
  if (!e164) return null;
  const base = `https://wa.me/${e164.replace('+', '')}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function formatPhoneInternational(value?: string | null): string {
  if (!value) return '';
  const p = parsePhoneNumberFromString(value);
  return p ? p.formatInternational() : value;
}
