/**
 * Countries by their ISO 3166-1 alpha-2 code, named in the reader's language
 * by the browser (Intl.DisplayNames), so no list of names ships with Surmai.
 */
const CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO ' +
  'JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR ' +
  'MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO ' +
  'RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV ' +
  'TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW';

export const COUNTRY_CODES = CODES.split(' ');

const namesFor = (locale?: string) => {
  try {
    return new Intl.DisplayNames(locale ? [locale, 'en'] : ['en'], { type: 'region' });
  } catch {
    return undefined;
  }
};

/** A country's name in the given language, or its code when the browser has none. */
export const countryName = (code: string | undefined, locale?: string) => {
  if (!code) return '';
  const upper = code.toUpperCase();
  try {
    return namesFor(locale)?.of(upper) || upper;
  } catch {
    return upper;
  }
};

/** The flag of a country, made of the two regional indicator letters of its code. */
export const countryFlag = (code: string | undefined) =>
  code && /^[A-Za-z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code.toUpperCase()].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65))
    : '';

/** Every country as a Select option, sorted by its name in the given language. */
export const countryOptions = (locale?: string) =>
  COUNTRY_CODES.map((code) => ({ code, name: countryName(code, locale) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))
    .map(({ code, name }) => ({ value: code, label: `${countryFlag(code)} ${name}` }));

// Names the places and airport datasets use that differ from the browser's English name
const ALIASES: Record<string, string> = {
  'united states of america': 'US',
  usa: 'US',
  'united kingdom of great britain and northern ireland': 'GB',
  uk: 'GB',
  'czech republic': 'CZ',
  russia: 'RU',
  'south korea': 'KR',
  'korea, republic of': 'KR',
  'north korea': 'KP',
  'viet nam': 'VN',
  vietnam: 'VN',
  turkey: 'TR',
  türkiye: 'TR',
  'ivory coast': 'CI',
  "cote d'ivoire": 'CI',
  'cape verde': 'CV',
  swaziland: 'SZ',
  macedonia: 'MK',
  burma: 'MM',
  'the netherlands': 'NL',
  holland: 'NL',
  'hong kong sar china': 'HK',
  'macao sar china': 'MO',
  'palestinian territories': 'PS',
  'vatican city': 'VA',
};

let byName: Map<string, string> | undefined;

/** The ISO code of a country named in English, as the places and airport datasets name them. */
export const countryCodeFor = (name: string | undefined) => {
  if (!name) return undefined;
  const key = name.trim().toLowerCase();
  if (!byName) {
    byName = new Map(COUNTRY_CODES.map((code) => [countryName(code, 'en').toLowerCase(), code]));
  }
  return ALIASES[key] || byName.get(key);
};
