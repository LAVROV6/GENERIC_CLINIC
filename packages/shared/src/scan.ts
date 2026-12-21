import type { DocumentCategory, ScanKind } from './enums.js';

/** Types shared by the extraction service and the review screen. */
export type FieldConfidence = 'high' | 'medium' | 'low';
export interface ExtractedField {
  /** Text value; dates are YYYY-MM-DD, countries ISO alpha-2, gender a GENDERS value, sex F/M/X */
  value: string;
  confidence: FieldConfidence;
  /** The line of the document the value was read from, to help the reviewer */
  source?: string;
}

export const SCAN_CLIENT_FIELDS = [
  'firstName', 'lastName', 'dateOfBirth', 'gender', 'nationality', 'residenceCountry', 'city',
  'email', 'phone', 'whatsapp', 'emergencyContactName', 'emergencyContactPhone',
] as const;
export type ScanClientField = (typeof SCAN_CLIENT_FIELDS)[number];

export const SCAN_PASSPORT_FIELDS = [
  'documentType', 'passportNumber', 'surname', 'givenNames', 'nationality', 'issuingCountry', 'sex',
  'dateOfBirth', 'placeOfBirth', 'issueDate', 'expiryDate', 'issuingAuthority',
] as const;
export type ScanPassportField = (typeof SCAN_PASSPORT_FIELDS)[number];

export interface ScanResult {
  kind: ScanKind;
  /** 'local' = OCR on this server; 'ai' = AI extraction service */
  engine: 'local' | 'ai';
  client: Partial<Record<ScanClientField, ExtractedField>>;
  passport?: Partial<Record<ScanPassportField, ExtractedField>>;
  /** Present when a machine-readable zone was found */
  mrz?: { valid: boolean; lines: string[]; checks: Record<string, boolean> };
  document: { suggestedCategory: DocumentCategory; date?: string | null; title?: string | null };
  /** Recognised text (for the reviewer to search; never shown outside the review screen) */
  text: string;
  /** Mean OCR confidence 0–100 when local OCR was used */
  ocrConfidence?: number;
  /** Codes such as 'no_mrz', 'mrz_check_failed', 'low_quality', 'ai_failed' */
  warnings: string[];
}
