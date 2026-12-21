import ExcelJS from 'exceljs';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { clientBaseSchema, normalizeEmail, normalizeName, normalizePhoneDigits } from '@ivf/shared';
import { prisma } from '../db';
import { badRequest } from '../common/errors';
import { findDuplicates, type DuplicateCandidate } from '../clients/clients.service';

export const IMPORT_FIELDS = [
  'firstName', 'lastName', 'dateOfBirth', 'gender', 'nationality', 'residenceCountry', 'city',
  'preferredLanguage', 'email', 'phone', 'whatsapp', 'source', 'adminNotes', 'status',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type Mapping = Partial<Record<ImportField, string>>;

const SYNONYMS: Record<ImportField, string[]> = {
  firstName: ['first name', 'firstname', 'prenom', 'prénom', 'given name', 'الاسم الأول', 'الاسم'],
  lastName: ['last name', 'lastname', 'surname', 'nom', 'nom de famille', 'family name', 'اسم العائلة', 'اللقب'],
  dateOfBirth: ['date of birth', 'dob', 'birth date', 'date de naissance', 'naissance', 'تاريخ الميلاد'],
  gender: ['gender', 'sex', 'genre', 'sexe', 'الجنس'],
  nationality: ['nationality', 'nationalite', 'nationalité', 'الجنسية'],
  residenceCountry: ['country', 'country of residence', 'residence', 'pays', 'pays de residence', 'pays de résidence', 'بلد الإقامة', 'البلد'],
  city: ['city', 'ville', 'المدينة'],
  preferredLanguage: ['language', 'preferred language', 'langue', 'langue preferee', 'langue préférée', 'اللغة', 'اللغة المفضلة'],
  email: ['email', 'e-mail', 'mail', 'courriel', 'البريد الإلكتروني'],
  phone: ['phone', 'telephone', 'téléphone', 'tel', 'mobile', 'portable', 'الهاتف'],
  whatsapp: ['whatsapp', 'واتساب'],
  source: ['source', 'referral', 'referral source', 'origine', 'المصدر'],
  adminNotes: ['notes', 'note', 'remarks', 'remarques', 'ملاحظات'],
  status: ['status', 'statut', 'الحالة'],
};

const key = (s: string) => normalizeName(s).replace(/[_:]/g, ' ').replace(/\s+/g, ' ').trim();

export function autoMap(headers: string[]): Mapping {
  const m: Mapping = {};
  for (const f of IMPORT_FIELDS) {
    const syn = SYNONYMS[f].map(key);
    const h = headers.find((x) => syn.includes(key(x)));
    if (h) m[f] = h;
  }
  return m;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('hyperlink' in v) return String((v as { hyperlink: string }).hyperlink).replace(/^mailto:/, '');
  }
  return String(v).trim();
}

export async function readSheet(buf: Buffer): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw badRequest('invalid_excel_file');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest('empty_workbook');
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => { headers[col - 1] = cellText(cell.value); });
  if (!headers.filter(Boolean).length) throw badRequest('no_header_row');
  const rows: Record<string, string>[] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const r: Record<string, string> = {};
    headers.forEach((h, i) => { if (h) r[h] = cellText(row.getCell(i + 1).value); });
    if (Object.values(r).some((v) => v)) rows.push(r);
  });
  if (rows.length > 5000) throw badRequest('too_many_rows');
  return { headers: headers.filter(Boolean), rows };
}

type CountryRow = { id: string; iso2: string; nameFr: string; nameEn: string; nameAr: string };
function countryMatcher(countries: CountryRow[]) {
  const map = new Map<string, CountryRow>();
  for (const c of countries) for (const n of [c.iso2, c.nameFr, c.nameEn, c.nameAr]) map.set(key(n), c);
  return (v: string) => (v ? map.get(key(v)) ?? null : null);
}

const LANG: Record<string, 'fr' | 'ar' | 'en'> = {
  fr: 'fr', francais: 'fr', french: 'fr', 'الفرنسية': 'fr', ar: 'ar', arabe: 'ar', arabic: 'ar', 'العربية': 'ar', en: 'en', anglais: 'en', english: 'en', 'الإنجليزية': 'en',
};
const GENDER: Record<string, string> = { f: 'FEMALE', female: 'FEMALE', femme: 'FEMALE', feminin: 'FEMALE', m: 'MALE', male: 'MALE', homme: 'MALE', masculin: 'MALE' };

function parseDate(v: string): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy (European)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return v; // let validation report it
}

function parsePhone(v: string, country?: string | null): string | null {
  if (!v) return null;
  const cleaned = v.replace(/^00/, '+');
  const p = parsePhoneNumberFromString(cleaned, (country ?? undefined) as CountryCode | undefined);
  return p && p.isValid() ? p.number : cleaned;
}

export interface PreviewRow {
  index: number;
  data: Record<string, unknown>;
  errors: { field: string; message: string }[];
  duplicates: DuplicateCandidate[];
  inFileDuplicateOf: number | null;
}

export async function validateRows(raw: Record<string, string>[], mapping: Mapping): Promise<PreviewRow[]> {
  const countries = await prisma.country.findMany({ select: { id: true, iso2: true, nameFr: true, nameEn: true, nameAr: true } });
  const matchCountry = countryMatcher(countries);
  const get = (r: Record<string, string>, f: ImportField) => (mapping[f] ? (r[mapping[f]!] ?? '').trim() : '');
  const seen = new Map<string, number>();
  const out: PreviewRow[] = [];

  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const errors: PreviewRow['errors'] = [];
    const residence = matchCountry(get(r, 'residenceCountry'));
    const nationality = matchCountry(get(r, 'nationality'));
    if (get(r, 'residenceCountry') && !residence) errors.push({ field: 'residenceCountry', message: 'unknown_country' });
    if (get(r, 'nationality') && !nationality) errors.push({ field: 'nationality', message: 'unknown_country' });
    const langRaw = key(get(r, 'preferredLanguage'));
    const gRaw = key(get(r, 'gender'));
    const candidate = {
      firstName: get(r, 'firstName'),
      lastName: get(r, 'lastName'),
      dateOfBirth: parseDate(get(r, 'dateOfBirth')),
      gender: gRaw ? GENDER[gRaw] ?? null : null,
      nationalityId: nationality?.id ?? null,
      residenceCountryId: residence?.id ?? null,
      city: get(r, 'city'),
      preferredLanguage: langRaw ? LANG[langRaw] ?? 'fr' : 'fr',
      email: get(r, 'email'),
      phone: parsePhone(get(r, 'phone'), residence?.iso2),
      whatsapp: parsePhone(get(r, 'whatsapp'), residence?.iso2),
      source: get(r, 'source') || 'Excel import',
      adminNotes: get(r, 'adminNotes'),
      status: (['ENQUIRY', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const).find((s) => s === get(r, 'status').toUpperCase()) ?? 'ENQUIRY',
    };
    const parsed = clientBaseSchema.safeParse(candidate);
    if (!parsed.success) for (const iss of parsed.error.issues) errors.push({ field: iss.path.join('.'), message: iss.message });
    const data = parsed.success ? parsed.data : candidate;

    // Duplicates inside the file itself
    const keys = [
      normalizeEmail(candidate.email || null) && `e:${normalizeEmail(candidate.email)}`,
      normalizePhoneDigits(candidate.phone) && `p:${normalizePhoneDigits(candidate.phone)}`,
      candidate.firstName && candidate.lastName && `n:${normalizeName(candidate.firstName)}|${normalizeName(candidate.lastName)}|${candidate.dateOfBirth ?? ''}`,
    ].filter(Boolean) as string[];
    let inFile: number | null = null;
    for (const k of keys) { if (seen.has(k)) { inFile = seen.get(k)!; break; } }
    for (const k of keys) if (!seen.has(k)) seen.set(k, i);

    const duplicates = parsed.success ? await findDuplicates({ ...parsed.data, dateOfBirth: parsed.data.dateOfBirth ?? null }) : [];
    out.push({ index: i, data, errors, duplicates, inFileDuplicateOf: inFile });
  }
  return out;
}

export function summarize(rows: PreviewRow[]) {
  return {
    total: rows.length,
    valid: rows.filter((r) => !r.errors.length).length,
    invalid: rows.filter((r) => r.errors.length).length,
    possibleDuplicates: rows.filter((r) => r.duplicates.length || r.inFileDuplicateOf !== null).length,
  };
}

export async function buildImportTemplate(): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Clients');
  ws.columns = [
    'Prénom', 'Nom', 'Date de naissance', 'Genre', 'Nationalité', 'Pays de résidence', 'Ville', 'Langue', 'E-mail', 'Téléphone', 'WhatsApp', 'Source', 'Notes',
  ].map((h) => ({ header: h, key: h, width: 18 }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.addRow(['Exemple', 'CLIENT', '15/04/1988', 'F', 'Maroc', 'France', 'Lyon', 'Français', 'exemple@example.com', '+33 6 12 34 56 78', '+33 6 12 34 56 78', 'Site web', '']);
  ws.getRow(2).font = { italic: true, color: { argb: 'FF888888' } };
  return wb;
}
