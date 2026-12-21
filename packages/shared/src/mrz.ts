/**
 * Machine-readable zone (MRZ) parser for passports (ICAO 9303 TD3) and ID cards (TD1 / TD2).
 * Works on raw OCR text: finds the MRZ lines, repairs common OCR confusions (O↔0, I↔1, …)
 * and checks every check digit, so a result marked `valid` can be trusted field by field.
 */

// ISO 3166-1 alpha-3 → alpha-2, plus the ICAO-specific codes used in passports.
const A3 =
  'AFG:AF,ALA:AX,ALB:AL,DZA:DZ,ASM:AS,AND:AD,AGO:AO,AIA:AI,ATA:AQ,ATG:AG,ARG:AR,ARM:AM,ABW:AW,AUS:AU,AUT:AT,AZE:AZ,BHS:BS,BHR:BH,' +
  'BGD:BD,BRB:BB,BLR:BY,BEL:BE,BLZ:BZ,BEN:BJ,BMU:BM,BTN:BT,BOL:BO,BES:BQ,BIH:BA,BWA:BW,BVT:BV,BRA:BR,IOT:IO,BRN:BN,BGR:BG,BFA:BF,' +
  'BDI:BI,CPV:CV,KHM:KH,CMR:CM,CAN:CA,CYM:KY,CAF:CF,TCD:TD,CHL:CL,CHN:CN,CXR:CX,CCK:CC,COL:CO,COM:KM,COG:CG,COD:CD,COK:CK,CRI:CR,' +
  'CIV:CI,HRV:HR,CUB:CU,CUW:CW,CYP:CY,CZE:CZ,DNK:DK,DJI:DJ,DMA:DM,DOM:DO,ECU:EC,EGY:EG,SLV:SV,GNQ:GQ,ERI:ER,EST:EE,SWZ:SZ,ETH:ET,' +
  'FLK:FK,FRO:FO,FJI:FJ,FIN:FI,FRA:FR,GUF:GF,PYF:PF,ATF:TF,GAB:GA,GMB:GM,GEO:GE,DEU:DE,GHA:GH,GIB:GI,GRC:GR,GRL:GL,GRD:GD,GLP:GP,' +
  'GUM:GU,GTM:GT,GGY:GG,GIN:GN,GNB:GW,GUY:GY,HTI:HT,HMD:HM,VAT:VA,HND:HN,HKG:HK,HUN:HU,ISL:IS,IND:IN,IDN:ID,IRN:IR,IRQ:IQ,IRL:IE,' +
  'IMN:IM,ISR:IL,ITA:IT,JAM:JM,JPN:JP,JEY:JE,JOR:JO,KAZ:KZ,KEN:KE,KIR:KI,PRK:KP,KOR:KR,KWT:KW,KGZ:KG,LAO:LA,LVA:LV,LBN:LB,LSO:LS,' +
  'LBR:LR,LBY:LY,LIE:LI,LTU:LT,LUX:LU,MAC:MO,MDG:MG,MWI:MW,MYS:MY,MDV:MV,MLI:ML,MLT:MT,MHL:MH,MTQ:MQ,MRT:MR,MUS:MU,MYT:YT,MEX:MX,' +
  'FSM:FM,MDA:MD,MCO:MC,MNG:MN,MNE:ME,MSR:MS,MAR:MA,MOZ:MZ,MMR:MM,NAM:NA,NRU:NR,NPL:NP,NLD:NL,NCL:NC,NZL:NZ,NIC:NI,NER:NE,NGA:NG,' +
  'NIU:NU,NFK:NF,MKD:MK,MNP:MP,NOR:NO,OMN:OM,PAK:PK,PLW:PW,PSE:PS,PAN:PA,PNG:PG,PRY:PY,PER:PE,PHL:PH,PCN:PN,POL:PL,PRT:PT,PRI:PR,' +
  'QAT:QA,REU:RE,ROU:RO,RUS:RU,RWA:RW,BLM:BL,SHN:SH,KNA:KN,LCA:LC,MAF:MF,SPM:PM,VCT:VC,WSM:WS,SMR:SM,STP:ST,SAU:SA,SEN:SN,SRB:RS,' +
  'SYC:SC,SLE:SL,SGP:SG,SXM:SX,SVK:SK,SVN:SI,SLB:SB,SOM:SO,ZAF:ZA,SGS:GS,SSD:SS,ESP:ES,LKA:LK,SDN:SD,SUR:SR,SJM:SJ,SWE:SE,CHE:CH,' +
  'SYR:SY,TWN:TW,TJK:TJ,TZA:TZ,THA:TH,TLS:TL,TGO:TG,TKL:TK,TON:TO,TTO:TT,TUN:TN,TUR:TR,TKM:TM,TCA:TC,TUV:TV,UGA:UG,UKR:UA,ARE:AE,' +
  'GBR:GB,USA:US,UMI:UM,URY:UY,UZB:UZ,VUT:VU,VEN:VE,VNM:VN,VGB:VG,VIR:VI,WLF:WF,ESH:EH,YEM:YE,ZMB:ZM,ZWE:ZW,' +
  // ICAO codes that are not ISO alpha-3
  'D:DE,GBD:GB,GBN:GB,GBO:GB,GBP:GB,GBS:GB,RKS:XK,XKX:XK';
const ALPHA3_TO_2: Record<string, string> = Object.fromEntries(A3.split(',').map((p) => p.split(':')));

/** Converts an MRZ / ISO alpha-3 country code to alpha-2 (null for UN, refugee, stateless, etc.). */
export function alpha3ToAlpha2(code: string | null | undefined): string | null {
  if (!code) return null;
  return ALPHA3_TO_2[code.replace(/</g, '').toUpperCase()] ?? null;
}

export interface MrzResult {
  format: 'TD3' | 'TD2' | 'TD1';
  documentType: string;
  /** Alpha-3 / ICAO codes as printed */
  issuingState: string;
  nationality: string;
  /** Alpha-2 equivalents (null if not a country, e.g. UNO) */
  issuingCountryIso2: string | null;
  nationalityIso2: string | null;
  surname: string;
  givenNames: string;
  documentNumber: string;
  /** YYYY-MM-DD */
  dateOfBirth: string | null;
  sex: 'F' | 'M' | 'X';
  /** YYYY-MM-DD */
  expiryDate: string | null;
  personalNumber: string;
  checks: { documentNumber: boolean; dateOfBirth: boolean; expiryDate: boolean; composite: boolean };
  /** True when every check digit matches. */
  valid: boolean;
  lines: string[];
}

const charValue = (c: string) => (c === '<' ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55);
export function mrzCheckDigit(s: string): number {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += charValue(s[i]) * w[i % 3];
  return sum % 10;
}
const checkOk = (field: string, digit: string) => /\d/.test(digit) && mrzCheckDigit(field) === Number(digit);
/** An empty optional field may carry '<' instead of a check digit. */
const optionalCheckOk = (field: string, digit: string) => (/^<*$/.test(field) && (digit === '<' || digit === '0')) || checkOk(field, digit);

const TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4' };
const TO_ALPHA: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '4': 'A' };
const digits = (s: string) => s.replace(/[^0-9<]/g, (c) => TO_DIGIT[c] ?? c);
const alpha = (s: string) => s.replace(/[0-9]/g, (c) => TO_ALPHA[c] ?? c);

/** Normalises one OCR line: uppercase, common lookalikes for '<', drops anything not in the MRZ alphabet. */
export function normaliseMrzLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/[«‹＜]/g, '<')
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9<]/g, '');
}

function yymmdd(s: string, kind: 'birth' | 'expiry', now = new Date()): string | null {
  if (!/^\d{6}$/.test(s)) return null;
  const yy = Number(s.slice(0, 2));
  const mm = Number(s.slice(2, 4));
  const dd = Number(s.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const cur = now.getUTCFullYear() % 100;
  // Birth dates are in the past; expiry dates are at most ~20 years ahead.
  const century = kind === 'birth' ? (yy > cur ? 1900 : 2000) : yy > cur + 30 ? 1900 : 2000;
  return `${century + yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function names(field: string): { surname: string; givenNames: string } {
  // OCR sometimes reads the '<' filler as K or C: drop long trailing runs of them.
  const f = field.replace(/[<KC]{4,}$/, '').replace(/<+$/, '');
  const [sur, ...rest] = f.split('<<');
  const clean = (s: string) => alpha(s).replace(/<+/g, ' ').trim();
  return { surname: clean(sur ?? ''), givenNames: clean(rest.join(' ')) };
}

/** Tries spelling variants of an alphanumeric field (O/0, I/1, …) until its check digit matches. */
function repairAlnum(field: string, digit: string): string {
  if (checkOk(field, digit)) return field;
  const swaps: Record<string, string> = { O: '0', '0': 'O', I: '1', '1': 'I', S: '5', '5': 'S', B: '8', '8': 'B', Z: '2', '2': 'Z', D: '0', Q: '0' };
  const pos = [...field].map((c, i) => (swaps[c] ? i : -1)).filter((i) => i >= 0).slice(0, 8);
  for (let mask = 1; mask < 1 << pos.length; mask++) {
    const chars = [...field];
    pos.forEach((p, b) => { if (mask & (1 << b)) chars[p] = swaps[chars[p]]; });
    const v = chars.join('');
    if (checkOk(v, digit)) return v;
  }
  return field;
}

const fit = (s: string, n: number) => (s.length >= n ? s.slice(0, n) : s + '<'.repeat(n - s.length));
const sexOf = (c: string): 'F' | 'M' | 'X' => (c === 'F' || c === 'M' ? c : 'X');

function parseTD3(l1: string, l2: string): MrzResult {
  l1 = fit(l1, 44);
  l2 = fit(l2, 44);
  const checkDigit = (c: string) => digits(c);
  const docDigit = checkDigit(l2[9]);
  const documentNumber = repairAlnum(l2.slice(0, 9), docDigit);
  const dob = digits(l2.slice(13, 19));
  const dobD = checkDigit(l2[19]);
  const exp = digits(l2.slice(21, 27));
  const expD = checkDigit(l2[27]);
  const personal = l2.slice(28, 42);
  const personalD = checkDigit(l2[42]);
  const compD = checkDigit(l2[43]);
  const composite = documentNumber + docDigit + dob + dobD + exp + expD + personal + personalD;
  const nationality = alpha(l2.slice(10, 13));
  const issuingState = alpha(l1.slice(2, 5));
  const checks = {
    documentNumber: checkOk(documentNumber, docDigit),
    dateOfBirth: checkOk(dob, dobD),
    expiryDate: checkOk(exp, expD),
    composite: checkOk(composite, compD) && optionalCheckOk(personal, personalD),
  };
  return {
    format: 'TD3',
    documentType: alpha(l1.slice(0, 2)).replace(/<+$/, ''),
    issuingState: issuingState.replace(/<+$/, ''),
    nationality: nationality.replace(/<+$/, ''),
    issuingCountryIso2: alpha3ToAlpha2(issuingState),
    nationalityIso2: alpha3ToAlpha2(nationality),
    ...names(l1.slice(5)),
    documentNumber: documentNumber.replace(/<+$/, ''),
    dateOfBirth: yymmdd(dob, 'birth'),
    sex: sexOf(l2[20]),
    expiryDate: yymmdd(exp, 'expiry'),
    personalNumber: personal.replace(/<+/g, ''),
    checks,
    valid: Object.values(checks).every(Boolean),
    lines: [l1, l2],
  };
}

function parseTD2(l1: string, l2: string): MrzResult {
  l1 = fit(l1, 36);
  l2 = fit(l2, 36);
  const docDigit = digits(l2[9]);
  const documentNumber = repairAlnum(l2.slice(0, 9), docDigit);
  const dob = digits(l2.slice(13, 19));
  const exp = digits(l2.slice(21, 27));
  const optional = l2.slice(28, 35);
  const composite = documentNumber + docDigit + dob + digits(l2[19]) + exp + digits(l2[27]) + optional;
  const nationality = alpha(l2.slice(10, 13));
  const issuingState = alpha(l1.slice(2, 5));
  const checks = {
    documentNumber: checkOk(documentNumber, docDigit),
    dateOfBirth: checkOk(dob, digits(l2[19])),
    expiryDate: checkOk(exp, digits(l2[27])),
    composite: checkOk(composite, digits(l2[35])),
  };
  return {
    format: 'TD2',
    documentType: alpha(l1.slice(0, 2)).replace(/<+$/, ''),
    issuingState: issuingState.replace(/<+$/, ''),
    nationality: nationality.replace(/<+$/, ''),
    issuingCountryIso2: alpha3ToAlpha2(issuingState),
    nationalityIso2: alpha3ToAlpha2(nationality),
    ...names(l1.slice(5)),
    documentNumber: documentNumber.replace(/<+$/, ''),
    dateOfBirth: yymmdd(dob, 'birth'),
    sex: sexOf(l2[20]),
    expiryDate: yymmdd(exp, 'expiry'),
    personalNumber: optional.replace(/<+/g, ''),
    checks,
    valid: Object.values(checks).every(Boolean),
    lines: [l1, l2],
  };
}

function parseTD1(l1: string, l2: string, l3: string): MrzResult {
  l1 = fit(l1, 30);
  l2 = fit(l2, 30);
  l3 = fit(l3, 30);
  const docDigit = digits(l1[14]);
  const documentNumber = repairAlnum(l1.slice(5, 14), docDigit);
  const dob = digits(l2.slice(0, 6));
  const exp = digits(l2.slice(8, 14));
  const composite = documentNumber + docDigit + l1.slice(15, 30) + dob + digits(l2[6]) + exp + digits(l2[14]) + l2.slice(18, 29);
  const nationality = alpha(l2.slice(15, 18));
  const issuingState = alpha(l1.slice(2, 5));
  const checks = {
    documentNumber: checkOk(documentNumber, docDigit),
    dateOfBirth: checkOk(dob, digits(l2[6])),
    expiryDate: checkOk(exp, digits(l2[14])),
    composite: checkOk(composite, digits(l2[29])),
  };
  return {
    format: 'TD1',
    documentType: alpha(l1.slice(0, 2)).replace(/<+$/, ''),
    issuingState: issuingState.replace(/<+$/, ''),
    nationality: nationality.replace(/<+$/, ''),
    issuingCountryIso2: alpha3ToAlpha2(issuingState),
    nationalityIso2: alpha3ToAlpha2(nationality),
    ...names(l3),
    documentNumber: documentNumber.replace(/<+$/, ''),
    dateOfBirth: yymmdd(dob, 'birth'),
    sex: sexOf(l2[7]),
    expiryDate: yymmdd(exp, 'expiry'),
    personalNumber: (l1.slice(15, 30) + l2.slice(18, 29)).replace(/<+/g, ''),
    checks,
    valid: Object.values(checks).every(Boolean),
    lines: [l1, l2, l3],
  };
}

const score = (r: MrzResult) => Object.values(r.checks).filter(Boolean).length;

/**
 * Finds and parses an MRZ in OCR text. Returns the best candidate (most check digits matching),
 * or null when nothing that looks like an MRZ is present.
 */
export function parseMrz(text: string): MrzResult | null {
  const lines = text.split(/\r?\n/).map(normaliseMrzLine).filter((l) => l.length >= 25);
  const candidates: MrzResult[] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    const c = lines[i + 2];
    // Line 1 of a passport / visa / ID starts with the document type letter followed by a country code.
    const looksLine1 = /^[PIACV][A-Z0-9<][A-Z0-9<]{3}/.test(a) && (a.match(/</g)?.length ?? 0) >= 2;
    if (!looksLine1 || !b) continue;
    if (a.length >= 40 || b.length >= 40) candidates.push(parseTD3(a, b));
    else if (c && a.length <= 32 && b.length <= 32 && c.length >= 25) candidates.push(parseTD1(a, b, c));
    else if (a.length >= 33) candidates.push(parseTD2(a, b));
    else candidates.push(parseTD3(a, b));
  }
  if (!candidates.length) return null;
  return candidates.sort((x, y) => score(y) - score(x))[0];
}
