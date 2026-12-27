import dayjs from 'dayjs';
import cs from 'dayjs/locale/cs';
import de from 'dayjs/locale/de';
import esMx from 'dayjs/locale/es-mx';
import fr from 'dayjs/locale/fr';
import ja from 'dayjs/locale/ja';

type DateLanguage = {
  /** dayjs' names and formats for the language */
  locale: ILocale;
  /** A day without its year, which dayjs has no format for */
  monthDay: string;
  monthYear: string;
};

// Part of the app rather than loaded when needed: they are small, and the
// language has to be there before anything is drawn, without a server too.
const languages: Record<string, DateLanguage> = {
  cs: { locale: cs, monthDay: 'D. MMM', monthYear: 'MMM YYYY' },
  de: { locale: de, monthDay: 'D. MMM', monthYear: 'MMM YYYY' },
  es: { locale: esMx, monthDay: 'D [de] MMM', monthYear: 'MMM [de] YYYY' },
  fr: { locale: fr, monthDay: 'D MMM', monthYear: 'MMM YYYY' },
  ja: { locale: ja, monthDay: 'M月D日', monthYear: 'YYYY年M月' },
};

/** The language dates are in now, or undefined for English, which dayjs has built in. */
const current = () => languages[dayjs.locale().split('-')[0]];

/** Writes dates in the app's language from here on, given as 'de-DE'. */
export const setDateLanguage = (language: string | undefined) => {
  dayjs.locale(languages[(language || '').split('-')[0]]?.locale.name || 'en');
};

/** "Dec 29", in the order the language has it. */
export const monthDayFormat = () => current()?.monthDay || 'MMM D';

/** "Dec 2026", in the order the language has it. */
export const monthYearFormat = () => current()?.monthYear || 'MMM YYYY';

const isoDay = (year: number, month: number, day: number) => {
  const date = dayjs(new Date(year, month, day));
  // 31 February would roll over into March
  return date.month() === month && date.date() === day ? date.format('YYYY-MM-DD') : null;
};

const plain = (word: string) => word.toLowerCase().replace(/\.$/, '');

/**
 * Reads a date typed into a field, as the field writes it ("29. Dez. 2026") or
 * in numbers in the language's own order ("29.12.2026"). The browser can only
 * read English ones. Nothing until the date is complete, with four digits for
 * the year.
 */
export const parseTypedDate = (typed: string): string | null => {
  const text = typed.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return isoDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const locale = current()?.locale;
  if (!locale) {
    const date = dayjs(text);
    return date.isValid() ? date.format('YYYY-MM-DD') : null;
  }

  const numbers = text.match(/\d+/g) || [];
  if (numbers.length === 3) {
    const order: string[] = (locale.formats.L || '').match(/YYYY|MM|DD/g) || [];
    const part = (name: string) => numbers[order.indexOf(name)] || '';
    return part('YYYY').length === 4 ? isoDay(Number(part('YYYY')), Number(part('MM')) - 1, Number(part('DD'))) : null;
  }

  const [day, year] = numbers;
  if (numbers.length !== 2 || year.length !== 4) return null;
  const words = (text.match(/\p{L}+/gu) || []).map(plain);
  const month = Array.from({ length: 12 }, (_, index) => index).find((index) =>
    [locale.months?.[index], locale.monthsShort?.[index]].some((name) => name && words.includes(plain(name)))
  );
  return month === undefined ? null : isoDay(Number(year), month, Number(day));
};
