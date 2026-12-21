import type { Canvas } from '@napi-rs/canvas';
import {
  parseMrz, type ExtractedField, type FieldConfidence, type MrzResult, type ScanKind, type ScanResult,
} from '@ivf/shared';
import { aiAvailable, extractWithAi } from './ai';
import { extractFromText, guessTitle, suggestCategory, type CountryName } from './fields';
import { bottomBand, loadUpright, readPdf, rotateScale } from './image';
import { ocrMrz, ocrText } from './ocr';

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'\-])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
const score = (m: MrzResult | null) => (m ? Object.values(m.checks).filter(Boolean).length + (m.valid ? 1 : 0) : -1);

/** Reads the MRZ from a page; tries the other orientations when the photo is sideways or upside down. */
async function findMrz(page: Canvas, textSoFar: string): Promise<{ mrz: MrzResult | null; rotation: 0 | 90 | 180 | 270 }> {
  let best: { mrz: MrzResult | null; rotation: 0 | 90 | 180 | 270 } = { mrz: parseMrz(textSoFar), rotation: 0 };
  if (best.mrz?.valid) return best;
  for (const rotation of [0, 180, 90, 270] as const) {
    const img = rotation ? rotateScale(page, rotation) : page;
    for (const band of [bottomBand(img), img]) {
      const mrz = parseMrz((await ocrMrz(band)).text);
      if (score(mrz) > score(best.mrz)) best = { mrz, rotation };
      if (best.mrz?.valid) return best;
    }
    if (best.mrz && score(best.mrz) >= 3) return best; // close enough; other orientations won't do better
  }
  return best;
}

const f = (value: string | null | undefined, confidence: FieldConfidence): ExtractedField | undefined => (value ? { value, confidence } : undefined);

function mergeMrz(result: ScanResult, mrz: MrzResult) {
  const c = (ok: boolean): FieldConfidence => (mrz.valid ? 'high' : ok ? 'medium' : 'low');
  const p = result.passport ?? (result.passport = {});
  const src = mrz.lines.join(' ');
  const put = (k: keyof NonNullable<ScanResult['passport']>, field?: ExtractedField) => { if (field) p[k] = { ...field, source: src }; };
  put('documentType', f(mrz.documentType, c(true)));
  put('passportNumber', f(mrz.documentNumber, c(mrz.checks.documentNumber)));
  put('surname', f(mrz.surname, c(mrz.checks.composite)));
  put('givenNames', f(mrz.givenNames, c(mrz.checks.composite)));
  put('nationality', f(mrz.nationalityIso2, c(mrz.checks.composite)));
  put('issuingCountry', f(mrz.issuingCountryIso2, c(mrz.checks.composite)));
  put('sex', f(mrz.sex, c(mrz.checks.composite)));
  put('dateOfBirth', f(mrz.dateOfBirth, c(mrz.checks.dateOfBirth)));
  put('expiryDate', f(mrz.expiryDate, c(mrz.checks.expiryDate)));
  // The MRZ also gives the client's identity; it beats labels read by OCR.
  const cl = result.client;
  const set = (k: keyof ScanResult['client'], field?: ExtractedField) => { if (field) cl[k] = { ...field, source: src }; };
  set('firstName', f(mrz.givenNames && titleCase(mrz.givenNames), c(mrz.checks.composite)));
  set('lastName', f(mrz.surname && titleCase(mrz.surname), c(mrz.checks.composite)));
  set('dateOfBirth', f(mrz.dateOfBirth, c(mrz.checks.dateOfBirth)));
  if (mrz.sex !== 'X') set('gender', f(mrz.sex === 'F' ? 'FEMALE' : 'MALE', c(mrz.checks.composite)));
  set('nationality', f(mrz.nationalityIso2, c(mrz.checks.composite)));
  result.mrz = { valid: mrz.valid, lines: mrz.lines, checks: mrz.checks };
}

/** AI values fill gaps and replace local OCR guesses — but never an MRZ value whose check digits passed. */
function mergeFields<K extends string>(target: Partial<Record<K, ExtractedField>>, ai: Partial<Record<K, ExtractedField>>, mrzValid: boolean) {
  for (const [k, v] of Object.entries(ai) as [K, ExtractedField][]) {
    const cur = target[k];
    if (cur && mrzValid && cur.confidence === 'high' && cur.source && /</.test(cur.source)) continue;
    target[k] = v;
  }
}

export async function extractDetails(kind: ScanKind, buf: Buffer, mime: string, countries: CountryName[]): Promise<ScanResult> {
  const result: ScanResult = { kind, engine: 'local', client: {}, document: { suggestedCategory: suggestCategory(kind, '') }, text: '', warnings: [] };
  const texts: string[] = [];
  const confidences: number[] = [];
  let firstPage: Canvas | null = null;

  if (mime === 'application/pdf') {
    const pdf = await readPdf(buf, { renderAll: kind === 'PASSPORT' });
    if (pdf.pageCount > pdf.texts.length) result.warnings.push('pages_truncated');
    for (let i = 0; i < pdf.texts.length; i++) {
      const rendered = pdf.pages.find((p) => p.index === i);
      if (i === 0 && rendered) firstPage = rendered.canvas;
      if (pdf.texts[i].replace(/\s/g, '').length >= 40) texts.push(pdf.texts[i]);
      else if (rendered) {
        const o = await ocrText(rendered.canvas);
        texts.push(o.text);
        confidences.push(o.confidence);
      }
    }
  } else {
    firstPage = await loadUpright(buf);
    const o = await ocrText(firstPage);
    texts.push(o.text);
    confidences.push(o.confidence);
  }
  let text = texts.join('\n\n');

  let mrzValid = false;
  if (kind === 'PASSPORT' && firstPage) {
    const { mrz, rotation } = await findMrz(firstPage, text);
    if (mrz) {
      mrzValid = mrz.valid;
      if (!mrz.valid) result.warnings.push('mrz_check_failed');
      if (rotation) {
        // The photo was sideways / upside down: read the printed fields again the right way up.
        const o = await ocrText(rotateScale(firstPage, rotation));
        text = o.text;
        confidences.splice(0, confidences.length, o.confidence);
      }
      const local = extractFromText(text, kind, countries);
      result.client = local.client;
      result.passport = local.passport;
      mergeMrz(result, mrz);
    } else {
      result.warnings.push('no_mrz');
    }
  }
  if (!result.mrz) {
    const local = extractFromText(text, kind, countries);
    result.client = local.client;
    if (kind === 'PASSPORT' || Object.keys(local.passport).length) result.passport = local.passport;
    result.document.date = local.documentDate;
  }
  result.text = text.slice(0, 20_000);
  if (confidences.length) {
    result.ocrConfidence = Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length);
    if (result.ocrConfidence < 55) result.warnings.push('low_quality');
  }
  result.document.suggestedCategory = suggestCategory(kind, text);
  result.document.title = kind === 'MEDICAL' ? guessTitle(text) : null;

  if (await aiAvailable()) {
    try {
      const media = mime === 'application/pdf'
        ? { mime: 'application/pdf' as const, data: buf }
        : { mime: 'image/jpeg' as const, data: rotateScale(firstPage!, 0, 1800).toBuffer('image/jpeg', 85) };
      const ai = await extractWithAi(kind, media);
      mergeFields(result.client, ai.client, mrzValid);
      if (Object.keys(ai.passport).length) mergeFields(result.passport ?? (result.passport = {}), ai.passport, mrzValid);
      result.document.date = ai.documentDate ?? result.document.date;
      if (kind === 'MEDICAL') {
        result.document.title = ai.documentTitle ?? result.document.title;
        result.document.suggestedCategory = ai.isLabResult ? 'LAB_RESULT' : 'MEDICAL_REPORT';
      }
      result.engine = 'ai';
      result.warnings = result.warnings.filter((w) => w !== 'low_quality');
    } catch {
      result.warnings.push('ai_failed');
    }
  }
  if (!Object.keys(result.client).length && !Object.keys(result.passport ?? {}).length) result.warnings.push('nothing_found');
  return result;
}
