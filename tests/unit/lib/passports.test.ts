import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { countryFlag, countryName, countryOptions } from '@src/lib/countries';
import {
  maskPassportNumber,
  newPassportId,
  passportStatus,
  travelPassport,
  travellerMatches,
} from '@src/lib/passports';

describe('passportStatus', () => {
  const today = dayjs('2026-12-21T10:00:00');

  it('tells expired, running out within six months, valid and unknown apart', () => {
    expect(passportStatus({ expiryDate: '2026-12-20' }, today)).toBe('expired');
    expect(passportStatus({ expiryDate: '2026-12-21' }, today)).toBe('expiring');
    expect(passportStatus({ expiryDate: '2027-06-01' }, today)).toBe('expiring');
    expect(passportStatus({ expiryDate: '2027-07-01' }, today)).toBe('valid');
    expect(passportStatus({}, today)).toBe('unknown');
    expect(passportStatus({ expiryDate: 'not a date' }, today)).toBe('unknown');
  });
});

describe('travelPassport', () => {
  it('picks the passport that stays valid longest', () => {
    const passport = travelPassport([
      { id: 'old', number: 'OLD', expiryDate: '2026-01-01' },
      { id: 'undated', number: 'UND' },
      { id: 'new', number: 'NEW', expiryDate: '2036-01-01' },
    ]);
    expect(passport?.id).toBe('new');
  });

  it('has none without a dated passport', () => {
    expect(travelPassport([{ id: 'undated', number: 'UND' }])).toBeUndefined();
    expect(travelPassport(undefined)).toBeUndefined();
  });
});

describe('passport numbers', () => {
  it('hides all but the last four characters', () => {
    expect(maskPassportNumber('X9081726')).toBe('•••• 1726');
    expect(maskPassportNumber('1234')).toBe('1234');
  });

  it('gives each passport an id like a record id', () => {
    const id = newPassportId();
    expect(id).toMatch(/^[a-z0-9]{15}$/);
    expect(newPassportId()).not.toBe(id);
  });
});

describe('countries', () => {
  it('names a country in the reader’s language from its code', () => {
    expect(countryName('PT', 'en')).toBe('Portugal');
    expect(countryName('de', 'de')).toBe('Deutschland');
    expect(countryName(undefined)).toBe('');
  });

  it('draws the flag from the code', () => {
    expect(countryFlag('PT')).toBe('🇵🇹');
    expect(countryFlag('nope')).toBe('');
  });

  it('lists every country sorted by name', () => {
    const options = countryOptions('en');
    expect(options.length).toBeGreaterThan(240);
    expect(options.find((option) => option.value === 'PT')?.label).toBe('🇵🇹 Portugal');
    expect(options[0].label.endsWith('Afghanistan')).toBe(true);
  });
});

describe('travellerMatches', () => {
  const ada = {
    legalName: 'Ada Lovelace',
    email: 'ada@example.com',
    passports: [{ id: 'p1', number: 'GB1234567', issuingCountry: 'GB' }],
    additionalFields: [{ key: 'known_traveller_number', label: 'Known Traveler Number (KTN)', value: '7384785' }],
  };
  const names = (code: string) => ({ GB: 'United Kingdom' })[code] || code;

  it('finds a traveler by name, email, passport number, country or another ID', () => {
    for (const query of ['ada', 'LOVELACE', 'example.com', 'gb12345', 'united kingdom', '7384785', 'ada king']) {
      expect(travellerMatches(ada, query, names)).toBe(true);
    }
  });

  it('needs every word to match, and ignores accents', () => {
    expect(travellerMatches(ada, 'ada grace', names)).toBe(false);
    expect(travellerMatches({ legalName: 'José Álvarez' }, 'jose alvarez')).toBe(true);
    expect(travellerMatches(ada, '   ')).toBe(true);
  });
});
