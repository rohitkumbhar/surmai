import type { Place } from '@src/types/trips.ts';

/** The way people without its accents type a name, as the server stores them; see SearchText in ascii_names.go. */
export const plain = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/[øłđðıßæœþ]/g, (letter) => LETTERS[letter]);

const LETTERS: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

/**
 * Another name to show next to the one a trip gets: the one that was typed, such
 * as Saigon for Ho Chi Minh City, or else the one in the person's language.
 */
export const otherName = (place: Place, typed: string, language: string): string | undefined => {
  const names = place.translations || {};
  const own = names[language.split('-')[0]] as string | undefined;
  const text = plain(typed.trim());
  const matches = (name?: string) => !!name && plain(name).includes(text);

  const found = matches(place.name) ? own : [own, ...Object.values(names).flat()].find(matches) || own;
  return found && plain(found) !== plain(place.name) ? found : undefined;
};
