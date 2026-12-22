import { describe, expect, it } from 'vitest';

import { duplicateTravellers, profileToKeep } from '@src/lib/duplicateTravellers.ts';

import type { AdminTraveller } from '@src/types/travellerAdmin.ts';

const profile = (id: string, fields: Partial<AdminTraveller> = {}): AdminTraveller => ({
  id,
  legalName: id,
  email: `${id}@example.com`,
  owner: null,
  managers: [],
  passports: [],
  additionalFields: [],
  documents: 0,
  account: null,
  trips: 0,
  created: '',
  ...fields,
});

describe('duplicateTravellers', () => {
  it('finds the same name, whatever its accents, case and punctuation', () => {
    const found = duplicateTravellers([
      profile('a', { legalName: 'José  García-López' }),
      profile('b', { legalName: 'jose garcia lopez' }),
      profile('c', { legalName: 'Josefa García' }),
    ]);
    expect([...found].sort()).toEqual(['a', 'b']);
  });

  it('finds the same passport number under another name', () => {
    const found = duplicateTravellers([
      profile('a', { passports: [{ id: '1', number: 'X 123-4' }] }),
      profile('b', { passports: [{ id: '2', number: 'x1234' }] }),
    ]);
    expect(found.size).toBe(2);
  });

  it('does not take empty values, or two passports of one person, for duplicates', () => {
    const found = duplicateTravellers([
      profile('a', {
        legalName: '',
        passports: [
          { id: '1', number: 'X1' },
          { id: '2', number: 'X1' },
        ],
      }),
      profile('b', { legalName: '', passports: [{ id: '3', number: '' }] }),
      profile('c', { passports: [{ id: '4', number: '' }] }),
    ]);
    expect(found.size).toBe(0);
  });
});

describe('profileToKeep', () => {
  it('prefers a traveler with an account, then the one on most trips', () => {
    const account = { id: 'u', name: 'U', email: 'u@example.com' };
    expect(profileToKeep([profile('a', { trips: 5 }), profile('b', { trips: 1, account })]).id).toBe('b');
    expect(profileToKeep([profile('a', { trips: 1 }), profile('b', { trips: 5 })]).id).toBe('b');
  });
});
