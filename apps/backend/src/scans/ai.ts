import {
  GENDERS, SCAN_CLIENT_FIELDS, SCAN_PASSPORT_FIELDS, type ExtractedField, type FieldConfidence, type ScanClientField, type ScanKind,
  type ScanPassportField,
} from '@ivf/shared';
import { config } from '../config';
import { getSetting } from '../settings/settings.service';
import type { ScanSettings } from '@ivf/shared';

/**
 * Optional AI extraction through Anthropic's API. Off unless ANTHROPIC_API_KEY is set AND an admin
 * has switched it on in Settings: the scan leaves the server, so the clinic needs a data processing
 * agreement first. Only identity, contact and passport details plus the document's date and title
 * are requested — the model is told not to read or summarise medical content.
 */

export const DEFAULT_SCAN_SETTINGS: ScanSettings = { aiEnabled: false, retentionDays: 30 };
export const getScanSettings = async (): Promise<ScanSettings> => ({ ...DEFAULT_SCAN_SETTINGS, ...(await getSetting('scanning', DEFAULT_SCAN_SETTINGS)) });
export const aiConfigured = () => Boolean(config.ANTHROPIC_API_KEY);
export async function aiAvailable() {
  return aiConfigured() && (await getScanSettings()).aiEnabled;
}

const field = (description: string) => ({
  type: ['object', 'null'],
  description,
  properties: { value: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
  required: ['value', 'confidence'],
});

const CLIENT_DESC: Record<ScanClientField, string> = {
  firstName: 'Given name(s) of the patient', lastName: 'Family name / surname of the patient',
  dateOfBirth: 'YYYY-MM-DD', gender: `One of ${GENDERS.join(', ')}`, nationality: 'ISO 3166-1 alpha-2 code',
  residenceCountry: 'Country of residence, ISO 3166-1 alpha-2 code', city: 'City of residence',
  email: 'E-mail address', phone: 'Phone number in E.164 format (+…) when the country is known', whatsapp: 'WhatsApp number, E.164',
  emergencyContactName: 'Emergency contact name', emergencyContactPhone: 'Emergency contact phone, E.164',
};
const PASSPORT_DESC: Record<ScanPassportField, string> = {
  documentType: 'ICAO document type code, usually P', passportNumber: 'Passport / document number',
  surname: 'Surname exactly as printed', givenNames: 'Given names as printed', nationality: 'ISO alpha-2',
  issuingCountry: 'Issuing country, ISO alpha-2', sex: 'F, M or X', dateOfBirth: 'YYYY-MM-DD', placeOfBirth: 'Place of birth',
  issueDate: 'YYYY-MM-DD', expiryDate: 'YYYY-MM-DD', issuingAuthority: 'Issuing authority',
};

const TOOL = {
  name: 'record_details',
  description: 'Record the details read from the document. Use null for anything not clearly present.',
  input_schema: {
    type: 'object',
    properties: {
      client: { type: 'object', properties: Object.fromEntries(SCAN_CLIENT_FIELDS.map((k) => [k, field(CLIENT_DESC[k])])) },
      passport: { type: ['object', 'null'], properties: Object.fromEntries(SCAN_PASSPORT_FIELDS.map((k) => [k, field(PASSPORT_DESC[k])])) },
      documentDate: { type: ['string', 'null'], description: 'Date of the document (report / sample / form), YYYY-MM-DD' },
      documentTitle: { type: ['string', 'null'], description: 'Short title of the document as printed, e.g. "Hormone panel" (no results or values)' },
      isLabResult: { type: 'boolean', description: 'True for laboratory results, false for reports, letters, forms' },
    },
    required: ['client', 'passport', 'documentDate', 'documentTitle', 'isLabResult'],
  },
};

const INSTRUCTIONS: Record<ScanKind, string> = {
  PATIENT_FORM: 'This is a patient registration / information form for a fertility clinic. Read the patient\'s identity and contact details. If a partner is also listed, record only the main patient.',
  PASSPORT: 'This is a passport or ID document page. Read the identity page and, if visible, the machine-readable zone (prefer the MRZ when both disagree). Fill "passport" and copy names, date of birth, sex (as gender) and nationality into "client".',
  MEDICAL: 'This is a medical document (lab result, report, letter). Only identify whose document it is (patient name, date of birth) and the document\'s date and title. Do not read, copy or summarise any medical findings or values.',
};

export interface AiFields {
  client: Partial<Record<ScanClientField, ExtractedField>>;
  passport: Partial<Record<ScanPassportField, ExtractedField>>;
  documentDate: string | null;
  documentTitle: string | null;
  isLabResult: boolean;
}

const CONF = new Set<FieldConfidence>(['high', 'medium', 'low']);
function cleanFields<K extends string>(o: unknown, keys: readonly K[]): Partial<Record<K, ExtractedField>> {
  const out: Partial<Record<K, ExtractedField>> = {};
  if (!o || typeof o !== 'object') return out;
  for (const k of keys) {
    const f = (o as Record<string, { value?: unknown; confidence?: unknown } | null>)[k];
    if (f && typeof f.value === 'string' && f.value.trim()) {
      out[k] = { value: f.value.trim().slice(0, 200), confidence: CONF.has(f.confidence as FieldConfidence) ? (f.confidence as FieldConfidence) : 'medium' };
    }
  }
  return out;
}

/** Sends the scan to the AI service. `media` is a JPEG/PNG image or the original PDF. */
export async function extractWithAi(kind: ScanKind, media: { mime: 'image/jpeg' | 'image/png' | 'application/pdf'; data: Buffer }): Promise<AiFields> {
  const block = media.mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: media.mime, data: media.data.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: media.mime, data: media.data.toString('base64') } };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': config.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: config.SCAN_AI_MODEL,
        max_tokens: 2000,
        system: 'You read scanned documents for a fertility clinic\'s travel coordinators and extract administrative details only. Never invent values: use null when a detail is missing or unreadable, and lower the confidence when unsure. Dates are YYYY-MM-DD, countries ISO 3166-1 alpha-2.',
        tools: [TOOL],
        tool_choice: { type: 'tool', name: TOOL.name },
        messages: [{ role: 'user', content: [block, { type: 'text', text: INSTRUCTIONS[kind] }] }],
      }),
    });
    if (!res.ok) throw new Error(`ai_http_${res.status}`);
    const body = (await res.json()) as { content?: { type: string; name?: string; input?: Record<string, unknown> }[] };
    const input = body.content?.find((c) => c.type === 'tool_use' && c.name === TOOL.name)?.input;
    if (!input) throw new Error('ai_no_result');
    return {
      client: cleanFields(input.client, SCAN_CLIENT_FIELDS),
      passport: cleanFields(input.passport, SCAN_PASSPORT_FIELDS),
      documentDate: typeof input.documentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.documentDate) ? input.documentDate : null,
      documentTitle: typeof input.documentTitle === 'string' ? input.documentTitle.slice(0, 150) : null,
      isLabResult: input.isLabResult === true,
    };
  } finally {
    clearTimeout(timer);
  }
}
