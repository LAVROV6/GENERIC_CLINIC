import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import type {
  DocumentCategory, ExtractedField, FieldConfidence, ScanClientField, ScanKind, ScanPassportField,
} from '@ivf/shared';

/**
 * Turns the recognised text of a form / passport page / medical document into field suggestions.
 * Everything is a suggestion: the coordinator reviews and ticks what gets saved.
 */

export interface CountryName { iso2: string; nameFr: string; nameEn: string; nameAr: string }

export const fold = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').toLowerCase().replace(/[’']/g, "'").trim();

type LabelKey =
  | ScanClientField | 'fullName' | 'patientName' | 'address' | 'documentDate'
  | 'passportNumber' | 'placeOfBirth' | 'issueDate' | 'expiryDate' | 'issuingAuthority' | 'sex';

// Labels as printed on forms (EN / FR / TR / AR), compared accent- and case-insensitively.
const LABELS: Record<LabelKey, string[]> = {
  firstName: ['first name', 'first names', 'given name', 'given names', 'forename', 'forenames', 'prenom', 'prenoms', 'adi', 'ad', 'isim', 'isimler', 'الاسم الأول', 'الاسم'],
  lastName: ['last name', 'surname', 'family name', 'nom de famille', 'nom de naissance', 'nom', 'soyadi', 'soyad', 'اسم العائلة', 'اللقب', 'الكنية'],
  fullName: ['full name', 'name and surname', 'nom et prenom', 'nom et prenoms', 'nom complet', 'prenom et nom', 'adi soyadi', 'ad soyad', 'ad-soyad', 'name', 'الاسم الكامل', 'الاسم واللقب'],
  patientName: ['patient name', 'patient', 'name of patient', 'nom du patient', 'nom de la patiente', 'patiente', 'hasta adi', 'hasta adi soyadi', 'hasta', 'اسم المريض', 'اسم المريضة', 'المريض'],
  dateOfBirth: ['date of birth', 'birth date', 'birthdate', 'dob', 'd.o.b', 'date de naissance', 'ne le', 'nee le', 'ne(e) le', 'dogum tarihi', 'تاريخ الميلاد', 'تاريخ الولادة'],
  gender: ['gender', 'sexe', 'genre', 'cinsiyet', 'cinsiyeti', 'الجنس'],
  sex: ['sex'],
  nationality: ['nationality', 'citizenship', 'nationalite', 'uyrugu', 'uyruk', 'vatandasligi', 'vatandaslik', 'الجنسية'],
  residenceCountry: ['country of residence', 'country', 'residence', 'pays de residence', 'pays', 'ikamet ulkesi', 'ulke', 'ikamet', 'بلد الإقامة', 'البلد', 'الدولة'],
  city: ['city', 'town', 'ville', 'sehir', 'il', 'المدينة'],
  address: ['address', 'home address', 'adresse', 'adres', 'العنوان'],
  email: ['e-mail', 'email', 'e mail', 'courriel', 'adresse e-mail', 'adresse email', 'e-posta', 'eposta', 'البريد الإلكتروني'],
  phone: ['phone', 'phone number', 'telephone', 'tel', 'mobile', 'mobile phone', 'cell', 'gsm', 'portable', 'numero de telephone', 'telefon', 'cep', 'cep telefonu', 'الهاتف', 'رقم الهاتف', 'الجوال'],
  whatsapp: ['whatsapp', 'whats app', 'whatsapp number', 'numero whatsapp', 'واتساب'],
  emergencyContactName: ['emergency contact', 'emergency contact name', 'in case of emergency', 'contact d\'urgence', 'personne a contacter', 'personne a prevenir', 'en cas d\'urgence', 'acil durum', 'acil durumda aranacak kisi', 'acil durum kisisi', 'جهة الاتصال في حالات الطوارئ'],
  emergencyContactPhone: ['emergency phone', 'emergency contact phone', 'emergency number', 'telephone d\'urgence', 'tel. urgence', 'acil durum telefonu', 'هاتف الطوارئ'],
  passportNumber: ['passport number', 'passport no', 'passport n°', 'passport', 'n° de passeport', 'numero de passeport', 'no de passeport', 'passeport', 'pasaport no', 'pasaport numarasi', 'pasaport', 'رقم جواز السفر', 'document no', 'document number', 'no du document'],
  placeOfBirth: ['place of birth', 'birthplace', 'lieu de naissance', 'dogum yeri', 'مكان الميلاد', 'محل الميلاد'],
  issueDate: ['date of issue', 'issue date', 'issued on', 'date de delivrance', 'delivre le', 'verilis tarihi', 'تاريخ الإصدار'],
  expiryDate: ['date of expiry', 'expiry date', 'expiration date', 'valid until', 'date d\'expiration', 'date d\'expiry', 'expire le', 'valable jusqu\'au', 'gecerlilik tarihi', 'son gecerlilik tarihi', 'تاريخ الانتهاء', 'تاريخ الانتهاء الصلاحية'],
  issuingAuthority: ['authority', 'issuing authority', 'autorite', 'delivre par', 'veren makam', 'makam', 'جهة الإصدار'],
  documentDate: ['report date', 'date of report', 'date du compte rendu', 'date du rapport', 'date de prelevement', 'date du prelevement', 'collection date', 'sample date', 'rapor tarihi', 'tarih', 'date', 'التاريخ'],
};

// Longest labels first so "nom de famille" wins over "nom", "date of birth" over "date".
const LABEL_LIST = (Object.entries(LABELS) as [LabelKey, string[]][])
  .flatMap(([key, ls]) => ls.map((l) => ({ key, label: fold(l) })))
  .sort((a, b) => b.label.length - a.label.length);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LABEL_RE = LABEL_LIST.map(({ key, label }) => ({
  key,
  // Label at the start of a segment, then a separator (":" "-" "." or 2+ spaces) or end of segment. Arabic has no \b.
  // Bilingual labels ("Lieu de naissance / Place of birth") and "(dd/mm/yyyy)" hints are skipped.
  re: new RegExp(`^${esc(label).replace(/ /g, '\\s*')}(?:\\s*\\(.{0,20}?\\))?(?:\\s*/\\s*[\\p{L}' .]{2,40}?(?=\\s*(?:[:：=]|$)))?\\s*(?:[:：=\\-–—.]+|\\s{2,}|$)\\s*(.*)$`, 'u'),
}));

interface Hit { key: LabelKey; value: string; source: string }

/** Finds "Label: value" pairs; a label alone on its line takes the next line as its value. */
export function findLabelled(text: string): Hit[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[|¦]/g, '   ').trimEnd());
  const hits: Hit[] = [];
  for (let i = 0; i < lines.length; i++) {
    // Several fields can share a line: "First name: Amina     Last name: Benali"
    const segments = lines[i].split(/\s{3,}|\t+/).map((s) => s.trim()).filter(Boolean);
    for (let j = 0; j < segments.length; j++) {
      const seg = segments[j];
      const f = fold(seg);
      for (const { key, re } of LABEL_RE) {
        const m = f.match(re);
        if (!m) continue;
        // Take the value from the original (unfolded) segment so accents and case survive.
        let value = m[1] ? seg.slice(seg.length - m[1].length).trim() : '';
        if (!value && segments[j + 1] && !LABEL_RE.some((l) => l.re.test(fold(segments[j + 1])))) value = segments[++j];
        if (!value) {
          // OCR often leaves a blank line between a label and its value.
          const next = lines.slice(i + 1, i + 3).find((l) => l.trim());
          if (next && !LABEL_RE.some((l) => l.re.test(fold(next.trim())))) value = next.trim();
        }
        value = value.replace(/^[:\-–.\s]+/, '').replace(/[_.\s]{3,}$/, '').trim();
        if (value && !/^[_.\-\s]+$/.test(value)) hits.push({ key, value, source: lines[i].trim().slice(0, 200) });
        break;
      }
    }
  }
  return hits;
}

// ── Value parsers ────────────────────────────────────────────────────
const MONTHS: Record<string, number> = {};
[
  ['january', 'janvier', 'ocak', 'jan', 'janv'], ['february', 'fevrier', 'subat', 'feb', 'fev', 'fevr'], ['march', 'mars', 'mart', 'mar'],
  ['april', 'avril', 'nisan', 'apr', 'avr'], ['may', 'mai', 'mayis'], ['june', 'juin', 'haziran', 'jun'], ['july', 'juillet', 'temmuz', 'jul', 'juil'],
  ['august', 'aout', 'agustos', 'aug'], ['september', 'septembre', 'eylul', 'sep', 'sept'], ['october', 'octobre', 'ekim', 'oct'],
  ['november', 'novembre', 'kasim', 'nov'], ['december', 'decembre', 'aralik', 'dec'],
].forEach((names, i) => names.forEach((n) => { MONTHS[n] = i + 1; }));

const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
const fullYear = (y: number, kind: 'past' | 'any') => {
  if (y >= 100) return y;
  const cur = new Date().getUTCFullYear() % 100;
  return kind === 'past' ? (y > cur ? 1900 + y : 2000 + y) : 2000 + y;
};

/** Parses a printed date. Day-first unless that is impossible (the clinic's clients rarely use US dates). */
export function parseDate(raw: string, kind: 'past' | 'any' = 'any'): { value: string; confidence: FieldConfidence } | null {
  const s = fold(raw).replace(/(\d)(st|nd|rd|th|er)\b/g, '$1');
  let m = s.match(/(\d{4})[./\-\s](\d{1,2})[./\-\s](\d{1,2})/);
  if (m) {
    const v = iso(+m[1], +m[2], +m[3]);
    return v ? { value: v, confidence: 'high' } : null;
  }
  m = s.match(/(\d{1,2})\s*[./\-\s]\s*(\d{1,2})\s*[./\-\s]\s*(\d{4}|\d{2}(?!\d))/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const y = fullYear(+m[3], kind);
    if (a > 12 && b <= 12) { const v = iso(y, b, a); return v ? { value: v, confidence: 'high' } : null; }
    if (b > 12 && a <= 12) { const v = iso(y, a, b); return v ? { value: v, confidence: 'medium' } : null; }
    const v = iso(y, b, a);
    return v ? { value: v, confidence: a === b ? 'high' : 'medium' } : null;
  }
  m = s.match(/(\d{1,2})\s+([a-z]{3,9})\.?\s+(\d{2,4})/) ?? null;
  if (m && MONTHS[m[2]]) {
    const v = iso(fullYear(+m[3], kind), MONTHS[m[2]], +m[1]);
    return v ? { value: v, confidence: 'high' } : null;
  }
  m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1]]) {
    const v = iso(+m[3], MONTHS[m[1]], +m[2]);
    return v ? { value: v, confidence: 'high' } : null;
  }
  return null;
}

export function parseGender(raw: string): 'FEMALE' | 'MALE' | null {
  const s = fold(raw).replace(/[^a-z؀-ۿ/ ]/g, ' ').trim();
  // A form often prints both options with one ticked ("☑ Female ☐ Male"): OCR can't tell which, so leave it to the reviewer.
  const both = /(female|femme|feminin|kadin)/.test(s) && /(\bmale|homme|masculin|erkek)/.test(s);
  if (both) return null;
  if (/^(f|female|woman|femme|feminin|feminine|f\/female|kadin|k|انثى|أنثى)\b/.test(s)) return 'FEMALE';
  if (/^(m|male|man|homme|masculin|erkek|e|ذكر)\b/.test(s)) return 'MALE';
  return null;
}

// Nationality adjectives (EN/FR/TR) for the clinic's main markets → ISO alpha-2.
const DEMONYMS: Record<string, string> = {
  french: 'FR', francais: 'FR', francaise: 'FR', fransiz: 'FR', belgian: 'BE', belge: 'BE', swiss: 'CH', suisse: 'CH',
  algerian: 'DZ', algerien: 'DZ', algerienne: 'DZ', cezayirli: 'DZ', moroccan: 'MA', marocain: 'MA', marocaine: 'MA', fasli: 'MA',
  tunisian: 'TN', tunisien: 'TN', tunisienne: 'TN', tunuslu: 'TN', libyan: 'LY', libyen: 'LY', libyenne: 'LY', egyptian: 'EG', egyptien: 'EG', egyptienne: 'EG', misirli: 'EG',
  lebanese: 'LB', libanais: 'LB', libanaise: 'LB', lubnanli: 'LB', jordanian: 'JO', jordanien: 'JO', jordanienne: 'JO', urdunlu: 'JO',
  saudi: 'SA', 'saudi arabian': 'SA', saoudien: 'SA', saoudienne: 'SA', emirati: 'AE', kuwaiti: 'KW', koweitien: 'KW', qatari: 'QA', iraqi: 'IQ', irakien: 'IQ', irakienne: 'IQ', irakli: 'IQ',
  syrian: 'SY', syrien: 'SY', syrienne: 'SY', suriyeli: 'SY', palestinian: 'PS', palestinien: 'PS', palestinienne: 'PS', iranian: 'IR', iranien: 'IR', iranienne: 'IR', iranli: 'IR',
  turkish: 'TR', turc: 'TR', turque: 'TR', turk: 'TR', 't.c.': 'TR', 'turkish cypriot': 'CY', cypriot: 'CY', chypriote: 'CY', kibrisli: 'CY',
  british: 'GB', britannique: 'GB', ingiliz: 'GB', english: 'GB', irish: 'IE', irlandais: 'IE', american: 'US', americain: 'US', americaine: 'US', amerikali: 'US',
  german: 'DE', allemand: 'DE', allemande: 'DE', alman: 'DE', dutch: 'NL', neerlandais: 'NL', hollandais: 'NL', hollandali: 'NL', italian: 'IT', italien: 'IT', italienne: 'IT', italyan: 'IT',
  spanish: 'ES', espagnol: 'ES', espagnole: 'ES', ispanyol: 'ES', canadian: 'CA', canadien: 'CA', canadienne: 'CA', kanadali: 'CA',
  nigerian: 'NG', nigerian_fr: 'NG', cameroonian: 'CM', camerounais: 'CM', camerounaise: 'CM', senegalese: 'SN', senegalais: 'SN', senegalaise: 'SN', ivorian: 'CI', ivoirien: 'CI', ivoirienne: 'CI',
  russian: 'RU', russe: 'RU', rus: 'RU', ukrainian: 'UA', ukrainien: 'UA', ukrainienne: 'UA', ukraynali: 'UA', kazakh: 'KZ', azerbaijani: 'AZ', azeri: 'AZ', azerbaycanli: 'AZ', georgian: 'GE', gurcu: 'GE',
  israeli: 'IL', israelien: 'IL', israelienne: 'IL', omani: 'OM', bahraini: 'BH', yemeni: 'YE', sudanese: 'SD', soudanais: 'SD', mauritanian: 'MR', mauritanien: 'MR', mauritanienne: 'MR',
};

const trNames = new Intl.DisplayNames(['tr'], { type: 'region' });
/** Matches a country name or nationality adjective in any of the four languages. */
export function matchCountry(raw: string, countries: CountryName[]): { iso2: string; confidence: FieldConfidence } | null {
  const s = fold(raw).replace(/[^\p{L}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (DEMONYMS[s]) return { iso2: DEMONYMS[s], confidence: 'high' };
  for (const c of countries) {
    const names = [c.nameEn, c.nameFr, c.nameAr, trNames.of(c.iso2) ?? ''].map(fold).filter(Boolean);
    if (names.includes(s)) return { iso2: c.iso2, confidence: 'high' };
  }
  // First word only: "Algérienne (née en France)", "France — Paris"
  const first = s.split(/[\s,;/(]+/)[0];
  if (DEMONYMS[first]) return { iso2: DEMONYMS[first], confidence: 'medium' };
  for (const c of countries) {
    const names = [c.nameEn, c.nameFr, trNames.of(c.iso2) ?? ''].map(fold);
    if (names.some((n) => n && (s.startsWith(n + ' ') || n === first))) return { iso2: c.iso2, confidence: 'medium' };
  }
  if (/^[a-z]{2}$/.test(s) && countries.some((c) => c.iso2 === s.toUpperCase())) return { iso2: s.toUpperCase(), confidence: 'low' };
  return null;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
/** E.164 when it can be parsed (using the client's country for numbers without +), else null. */
export function parsePhone(raw: string, country?: string | null): { value: string; confidence: FieldConfidence } | null {
  const cleaned = raw.replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0').replace(/^00/, '+');
  const m = cleaned.match(/\+?\d[\d\s().\-/]{6,}\d/);
  if (!m) return null;
  const num = m[0].replace(/[^\d+]/g, '').replace(/^00/, '+');
  const p = parsePhoneNumberFromString(num, (country ?? undefined) as CountryCode | undefined);
  if (p?.isValid()) return { value: p.number, confidence: num.startsWith('+') ? 'high' : 'medium' };
  return { value: num, confidence: 'low' };
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s'\-])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
const cleanName = (s: string) =>
  s.replace(/[0-9_:;|<>[\]{}=*#~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
/** Keeps names as written unless shouted in capitals (common on forms), which are title-cased. */
const nameValue = (s: string) => { const c = cleanName(s); return c === c.toUpperCase() ? titleCase(c) : c; };

/** "BENALI Amina" / "Amina Benali" → first + last name (surname in capitals wins). */
export function splitFullName(full: string): { firstName: string; lastName: string; confidence: FieldConfidence } | null {
  const parts = cleanName(full).split(' ').filter(Boolean);
  if (parts.length < 2) return null;
  const caps = parts.filter((p) => p.length > 1 && p === p.toUpperCase() && /\p{Lu}/u.test(p));
  if (caps.length && caps.length < parts.length) {
    return { lastName: titleCase(caps.join(' ')), firstName: parts.filter((p) => !caps.includes(p)).join(' '), confidence: 'medium' };
  }
  return { firstName: nameValue(parts.slice(0, -1).join(' ')), lastName: nameValue(parts[parts.length - 1]), confidence: 'low' };
}

const LAB_WORDS = /laborat|laboratu|resultat|results?\b|sonuc|analys|analiz|bilan|hemogram|hormon|\bamh\b|\bfsh\b|\blh\b|estradiol|progesteron|prolactin|tsh\b|spermogram|serolog|hiv|hbs|hcv|karyotyp|biochim|biochem|نتائج|مختبر|تحليل/;
const TITLE_WORDS = /report|compte rendu|rapport|rapor|epicrise|epikriz|lettre|letter|certificate|certificat|ordonnance|prescription|echograph|ultrason|ultrasound|hysteroscop|laparoscop|tahlil|تقرير/;

export function suggestCategory(kind: ScanKind, text: string): DocumentCategory {
  if (kind === 'PASSPORT') return 'PASSPORT';
  if (kind === 'PATIENT_FORM') return 'PATIENT_FORM';
  return LAB_WORDS.test(fold(text)) ? 'LAB_RESULT' : 'MEDICAL_REPORT';
}

/** First line that looks like a document title (e.g. "Compte rendu d'échographie"). */
export function guessTitle(text: string): string | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 4 && l.length <= 90);
  return lines.find((l) => TITLE_WORDS.test(fold(l)) || LAB_WORDS.test(fold(l))) ?? null;
}

export interface TextFields {
  client: Partial<Record<ScanClientField, ExtractedField>>;
  passport: Partial<Record<ScanPassportField, ExtractedField>>;
  documentDate: string | null;
}

/** Extracts client / passport fields from labelled text. */
export function extractFromText(text: string, kind: ScanKind, countries: CountryName[]): TextFields {
  const hits = findLabelled(text);
  const client: TextFields['client'] = {};
  const passport: TextFields['passport'] = {};
  const set = <K extends string>(o: Partial<Record<K, ExtractedField>>, k: K, value: string | null | undefined, confidence: FieldConfidence, source?: string) => {
    if (!value || o[k]) return; // first occurrence wins
    o[k] = { value, confidence, source };
  };
  let documentDate: string | null = null;
  const phoneHits: { key: 'phone' | 'whatsapp' | 'emergencyContactPhone'; raw: string; source: string }[] = [];
  const firstOf = (key: LabelKey) => hits.find((h) => h.key === key);

  for (const h of hits) {
    switch (h.key) {
      case 'firstName': set(client, 'firstName', nameValue(h.value), 'high', h.source); break;
      case 'lastName': set(client, 'lastName', nameValue(h.value), 'high', h.source); break;
      case 'fullName':
      case 'patientName': {
        const n = splitFullName(h.value);
        if (n) { set(client, 'firstName', n.firstName, n.confidence, h.source); set(client, 'lastName', n.lastName, n.confidence, h.source); }
        break;
      }
      case 'dateOfBirth': { const d = parseDate(h.value, 'past'); if (d) set(client, 'dateOfBirth', d.value, d.confidence, h.source); break; }
      case 'gender':
      case 'sex': { const g = parseGender(h.value); if (g) set(client, 'gender', g, 'medium', h.source); break; }
      case 'nationality': { const c = matchCountry(h.value, countries); if (c) set(client, 'nationality', c.iso2, c.confidence, h.source); break; }
      case 'residenceCountry': { const c = matchCountry(h.value, countries); if (c) set(client, 'residenceCountry', c.iso2, c.confidence, h.source); break; }
      case 'city': set(client, 'city', cleanName(h.value).slice(0, 120), 'medium', h.source); break;
      case 'address': {
        // Last comma-separated part that is not a postcode or a country is usually the city.
        const parts = h.value.split(/[,\n]/).map((p) => p.replace(/\b\d{4,6}\b/g, '').trim()).filter(Boolean);
        const country = parts.length > 1 ? matchCountry(parts[parts.length - 1], countries) : null;
        if (country) { set(client, 'residenceCountry', country.iso2, 'medium', h.source); parts.pop(); }
        if (parts.length > 1) set(client, 'city', cleanName(parts[parts.length - 1]), 'low', h.source);
        break;
      }
      case 'email': { const m = h.value.replace(/\s+/g, '').match(EMAIL_RE); if (m) set(client, 'email', m[0].toLowerCase(), 'high', h.source); break; }
      case 'phone':
      case 'whatsapp':
      case 'emergencyContactPhone': phoneHits.push({ key: h.key, raw: h.value, source: h.source }); break;
      case 'emergencyContactName': {
        // "Karim Benali — +33 6 12 34 56 78" → name and phone
        if (/\d{6,}|\d[\d\s().\-/]{8,}\d/.test(h.value)) phoneHits.push({ key: 'emergencyContactPhone', raw: h.value, source: h.source });
        const name = cleanName(h.value.replace(/\+?\d[\d\s().\-/]{6,}\d/, '').replace(/[()\-–—,]+\s*$/, ''));
        if (name.length > 1) set(client, 'emergencyContactName', name.slice(0, 150), 'medium', h.source);
        break;
      }
      case 'passportNumber': {
        const v = h.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (v.length >= 5 && v.length <= 15 && /\d/.test(v)) set(passport, 'passportNumber', v, 'medium', h.source);
        break;
      }
      case 'placeOfBirth': set(passport, 'placeOfBirth', cleanName(h.value).slice(0, 120), 'medium', h.source); break;
      case 'issueDate': { const d = parseDate(h.value, 'past'); if (d) set(passport, 'issueDate', d.value, d.confidence, h.source); break; }
      case 'expiryDate': { const d = parseDate(h.value, 'any'); if (d) set(passport, 'expiryDate', d.value, d.confidence, h.source); break; }
      case 'issuingAuthority': set(passport, 'issuingAuthority', cleanName(h.value).slice(0, 150), 'low', h.source); break;
      case 'documentDate': { if (!documentDate) documentDate = parseDate(h.value, 'any')?.value ?? null; break; }
    }
  }

  // Phones last: numbers written without +country are read with the country of residence (or nationality),
  // which may appear anywhere on the form.
  const region = client.residenceCountry?.value ?? client.nationality?.value;
  for (const ph of phoneHits) {
    const p = parsePhone(ph.raw, region);
    if (p) set(client, ph.key, p.value, p.confidence, ph.source);
  }

  // Unlabelled e-mail / phone anywhere on the page (forms often have them in a header or footer).
  if (!client.email) { const m = text.replace(/\s+@\s+/g, '@').match(EMAIL_RE); if (m) set(client, 'email', m[0].toLowerCase(), 'medium'); }
  if (kind === 'PATIENT_FORM' && !client.phone) {
    const line = text.split(/\r?\n/).find((l) => /\+\d[\d\s().\-]{7,}\d/.test(l) && !/fax|clinic|clinique|klinik/i.test(l));
    const p = line ? parsePhone(line) : null;
    if (p && p.confidence !== 'low') set(client, 'phone', p.value, 'low', line?.trim());
  }
  if (!client.whatsapp && client.phone && /whats\s?app/i.test(firstOf('phone')?.source ?? '')) client.whatsapp = { ...client.phone };
  return { client, passport, documentDate };
}
