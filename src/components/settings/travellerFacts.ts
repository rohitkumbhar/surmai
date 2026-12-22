import { useTranslation } from 'react-i18next';

import { countryFlag, countryName } from '@src/lib/countries.ts';
import { maskPassportNumber } from '@src/lib/passports.ts';

import type { AdminTraveller, NamedItem } from '@src/types/travellerAdmin.ts';
import type { TravellerPassport } from '@src/types/trips.ts';
import type { TFunction } from 'i18next';

/** A passport in a few characters: its flag and the end of its number. */
export const shortPassport = (t: TFunction, passport: TravellerPassport, language: string) =>
  [
    countryFlag(passport.issuingCountry),
    passport.number ? maskPassportNumber(passport.number) : t('passport_without_number', 'no number'),
    passport.issuingCountry && `(${countryName(passport.issuingCountry, language)})`,
  ]
    .filter(Boolean)
    .join(' ');

/** Whose email it is and who looks after the profile, on one line. */
export const travellerMeta = (t: TFunction, profile: AdminTraveller) =>
  [
    profile.email,
    profile.owner
      ? t('traveller_owner', 'Owner: {{name}}', { name: profile.owner.name || profile.owner.email })
      : t('traveller_no_owner', 'No owner'),
    !profile.account && t('traveller_no_account', 'No account with this email'),
  ]
    .filter(Boolean)
    .join(' · ');

const names = (items: NamedItem[], language: string) =>
  new Intl.ListFormat(language, { style: 'long', type: 'conjunction' }).format(items.map((item) => item.name || '—'));

export const useNames = () => {
  const { i18n } = useTranslation();
  return (items: NamedItem[]) => names(items, i18n.language);
};
