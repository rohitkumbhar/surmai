import type { AdminTraveller } from '@src/types/travellerAdmin.ts';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The profiles that look like another one: the same name, however it is
 * capitalised, accented or punctuated, or the same passport number.
 */
export const duplicateTravellers = (profiles: AdminTraveller[]) => {
  const byKey = new Map<string, Set<string>>();
  for (const profile of profiles) {
    const keys = [
      plain(profile.legalName) && `name ${plain(profile.legalName)}`,
      ...profile.passports.map((passport) => {
        const number = plain(passport.number || '').replaceAll(' ', '');
        return number && `passport ${number}`;
      }),
    ];
    for (const key of keys) {
      if (key) byKey.set(key, (byKey.get(key) || new Set()).add(profile.id));
    }
  }
  return new Set([...byKey.values()].filter((ids) => ids.size > 1).flatMap((ids) => [...ids]));
};

/** The profile to suggest keeping: one whose traveler has an account, then the one on most trips. */
export const profileToKeep = (profiles: AdminTraveller[]) =>
  [...profiles].sort((a, b) => Number(!!b.account) - Number(!!a.account) || b.trips - a.trips)[0];
