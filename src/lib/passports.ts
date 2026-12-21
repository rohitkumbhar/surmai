import dayjs from 'dayjs';

import type { TravellerPassport } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/** Many countries ask for a passport that is still valid this long after arrival. */
export const PASSPORT_VALIDITY_MONTHS = 6;

export type PassportStatus = 'expired' | 'expiring' | 'valid' | 'unknown';

/**
 * Whether a passport is still good on a day: expired, running out within six
 * months of it (which some countries refuse), valid, or unknown without a date.
 */
export const passportStatus = (
  passport: Pick<TravellerPassport, 'expiryDate'>,
  on: Dayjs = dayjs()
): PassportStatus => {
  if (!passport.expiryDate) return 'unknown';
  const expiry = dayjs(passport.expiryDate).endOf('day');
  if (!expiry.isValid()) return 'unknown';
  if (expiry.isBefore(on)) return 'expired';
  if (expiry.isBefore(on.add(PASSPORT_VALIDITY_MONTHS, 'month'))) return 'expiring';
  return 'valid';
};

/**
 * The passport someone would travel on: of the passports with an expiry
 * date, the one that stays valid longest. A renewed passport outranks the old
 * one, so the old one's expiry raises no warning.
 */
export const travelPassport = (passports: TravellerPassport[] | undefined) =>
  (passports || [])
    .filter((passport) => passport.expiryDate && dayjs(passport.expiryDate).isValid())
    .sort((a, b) => dayjs(b.expiryDate).valueOf() - dayjs(a.expiryDate).valueOf())[0];

/** The last four characters of a passport number, the rest hidden. */
export const maskPassportNumber = (number: string) => (number.length <= 4 ? number : `•••• ${number.slice(-4)}`);

/** A new passport's id, made in the browser like the ids of the records it is saved on. */
export const newPassportId = () => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const random = crypto.getRandomValues(new Uint8Array(15));
  return Array.from(random, (byte) => alphabet[byte % alphabet.length]).join('');
};

/**
 * Whether a traveler matches what was typed in the search: their name, email,
 * a passport's number or country, or another ID number. Case and accents are
 * ignored, and every word typed has to match.
 */
export const travellerMatches = (
  profile: {
    legalName?: string;
    email?: string;
    passports?: TravellerPassport[];
    additionalFields?: { label?: string; value?: string }[];
  },
  query: string,
  countryNameOf: (code: string) => string = (code) => code
) => {
  const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(
    [
      profile.legalName,
      profile.email,
      ...(profile.passports || []).flatMap((passport) => [
        passport.number,
        passport.issuingCountry && countryNameOf(passport.issuingCountry),
        passport.nationality && countryNameOf(passport.nationality),
      ]),
      ...(profile.additionalFields || []).flatMap((field) => [field.label, field.value]),
    ]
      .filter(Boolean)
      .join(' ')
  );
  return words.every((word) => haystack.includes(word));
};
