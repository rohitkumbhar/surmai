import { describe, expect, it } from 'vitest';

import { otherName } from '@src/lib/placeNames';

import type { Place } from '@src/types/trips';

const place = (name: string, translations?: Place['translations']) => ({ id: name, name, translations }) as Place;
const saigon = place('Ho Chi Minh City', { de: 'Ho-Chi-Minh-Stadt', ja: 'ホーチミン市', other: ['Saigon', 'Sài Gòn'] });

describe('otherName', () => {
  it.each([
    ['Saigon', 'en-US', 'Saigon'],
    ['sai gon', 'de-DE', 'Sài Gòn'],
    ['Sài G', 'en-US', 'Sài Gòn'],
    ['ho chi', 'de-DE', 'Ho-Chi-Minh-Stadt'],
    ['ho chi', 'en-US', undefined],
    ['ホーチ', 'en-US', 'ホーチミン市'],
  ])('for "%s" in %s is %s', (typed, language, expected) => {
    expect(otherName(saigon, typed, language)).toBe(expected);
  });

  it('leaves out a name that only differs in its accents', () => {
    expect(otherName(place('Tromsø', { es: 'Tromso' }), 'trom', 'es')).toBeUndefined();
  });

  it('manages without other names', () => {
    expect(otherName(place('Paris'), 'par', 'en-US')).toBeUndefined();
  });
});
