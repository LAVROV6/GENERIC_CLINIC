import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js';

// Countries where French / Arabic / English is an official or main administrative language.
export const FRENCH_SPEAKING = ['FR','BE','CH','LU','MC','CA','SN','CI','ML','BF','NE','GN','BJ','TG','CM','GA','CG','CD','CF','TD','MG','KM','DJ','RW','BI','HT','SC','VU','MU','RE','GP','MQ','GF','YT','NC','PF','PM','BL','MF','WF'];
export const ARABIC_SPEAKING = ['DZ','BH','EG','IQ','JO','KW','LB','LY','MA','MR','OM','PS','QA','SA','SD','SY','TN','AE','YE','EH','SO','TD','DJ','KM','IL'];
export const ENGLISH_SPEAKING = ['GB','IE','US','CA','AU','NZ','ZA','NG','GH','KE','UG','TZ','ZM','ZW','BW','NA','MW','SL','LR','GM','SS','CY','MT','IN','PK','SG','JM','TT','BS','BB','MU','RW','CM'];

export function languageGroupFor(iso2: string): 'fr' | 'ar' | 'en' | 'other' {
  // Order matters for countries with several languages: Arabic first, then French, then English.
  if (ARABIC_SPEAKING.includes(iso2) && !['TD', 'DJ', 'KM', 'IL'].includes(iso2)) return 'ar';
  if (FRENCH_SPEAKING.includes(iso2)) return 'fr';
  if (ENGLISH_SPEAKING.includes(iso2)) return 'en';
  if (ARABIC_SPEAKING.includes(iso2)) return 'ar';
  return 'other';
}

export interface CountryRecord {
  iso2: string;
  nameFr: string;
  nameEn: string;
  nameAr: string;
  dialCode: string;
  languageGroup: string;
}

/** Builds the full country list from ICU (names) and libphonenumber (dialling codes). */
export function buildCountryList(): CountryRecord[] {
  const fr = new Intl.DisplayNames(['fr'], { type: 'region' });
  const en = new Intl.DisplayNames(['en'], { type: 'region' });
  const ar = new Intl.DisplayNames(['ar'], { type: 'region' });
  return getCountries()
    .filter((c) => c !== 'AC' && c !== 'TA') // Ascension & Tristan share codes with SH
    .map((c: CountryCode) => ({
      iso2: c,
      nameFr: fr.of(c) ?? c,
      nameEn: en.of(c) ?? c,
      nameAr: ar.of(c) ?? c,
      dialCode: `+${getCountryCallingCode(c)}`,
      languageGroup: languageGroupFor(c),
    }))
    .sort((a, b) => a.nameEn.localeCompare(b.nameEn));
}

// Geographic regions used to group countries in pickers (roughly UN geoscheme; MENA kept together
// because it is a key market for the clinic). Every country from buildCountryList() must be listed.
export const REGIONS = ['europe', 'mena', 'africa', 'americas', 'asia', 'oceania'] as const;
export type Region = (typeof REGIONS)[number];
const REGION_MEMBERS: Record<Region, string> = {
  europe: 'AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  mena: 'AE BH DZ EG EH IL IQ IR JO KW LB LY MA MR OM PS QA SA SD SY TN TR YE',
  africa: 'AO BF BI BJ BW CD CF CG CI CM CV DJ ER ET GA GH GM GN GQ GW IO KE KM LR LS MG ML MU MW MZ NA NE NG RE RW SC SH SL SN SO SS ST SZ TD TG TZ UG YT ZA ZM ZW',
  americas: 'AG AI AR AW BB BL BM BO BQ BR BS BZ CA CL CO CR CU CW DM DO EC FK GD GF GL GP GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PM PR PY SR SV SX TC TT US UY VC VE VG VI',
  asia: 'AF BD BN BT CN HK ID IN JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN',
  oceania: 'AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PW SB TK TO TV VU WF WS',
};
const REGION_OF: Record<string, Region> = Object.fromEntries(
  REGIONS.flatMap((r) => REGION_MEMBERS[r].split(' ').map((iso2) => [iso2, r])),
);
export const regionFor = (iso2: string): Region | undefined => REGION_OF[iso2];
