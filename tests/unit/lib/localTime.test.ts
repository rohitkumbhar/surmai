import { afterEach, describe, expect, it, vi } from 'vitest';

import { fromStored, instant, minutesBetween, toStored } from '@src/lib/localTime';
import { convertSavedToBrowserDate, fakeAsUtcString, travelMinutes } from '@src/lib/time';

// The same local times are read and written in every browser zone.
const browserZones = ['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Pacific/Honolulu'];

describe('stored booking times', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(browserZones)('keeps the picked wall-clock time in %s', (zone) => {
    vi.stubEnv('TZ', zone);
    expect(toStored('2027-04-10 08:15:00')).toBe('2027-04-10T08:15:00Z');
    expect(toStored(new Date(2027, 3, 10, 8, 15))).toBe('2027-04-10T08:15:00Z');
    expect(fromStored('2027-04-10 08:15:00.000Z')).toBe('2027-04-10T08:15:00');
    expect(fromStored('2027-04-10T08:15:00Z')).toBe('2027-04-10T08:15:00');
    expect(fromStored('2027-04-10T08:15:00')).toBe('2027-04-10T08:15:00');
  });

  it.each(browserZones)('round-trips a time in the browser time zone gap of %s', (zone) => {
    vi.stubEnv('TZ', zone);
    // 02:30 on 14 March does not exist in Los Angeles, but it is a time in
    // another zone and must survive.
    expect(fromStored(toStored(fromStored('2027-03-14 02:30:00.000Z')))).toBe('2027-03-14T02:30:00');
  });

  it('has nothing to read or write for an empty value', () => {
    expect(toStored(undefined)).toBe('');
    expect(toStored('')).toBe('');
    expect(fromStored(undefined)).toBeUndefined();
    expect(fromStored('')).toBeUndefined();
    expect(fromStored('not a date')).toBeUndefined();
  });

  it('keeps the old helpers working as before', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(fakeAsUtcString('2027-04-10 08:15:00')).toBe('2027-04-10T08:15:00Z');
    expect(fakeAsUtcString(undefined)).toBe('');
    expect(convertSavedToBrowserDate('2027-04-10 08:15:00.000Z')).toBe('2027-04-10T08:15:00');
    expect(convertSavedToBrowserDate(undefined)).toBeUndefined();
  });
});

describe('instant', () => {
  const at = (value: string, zone: string) => instant(value, zone)?.toISOString();

  it.each([
    ['an ordinary time in New York', '2027-04-10 08:15:00.000Z', 'America/New_York', '2027-04-10T12:15:00.000Z'],
    ['inside New York spring-forward gap', '2027-03-14 02:30:00.000Z', 'America/New_York', '2027-03-14T07:30:00.000Z'],
    ['inside New York autumn overlap', '2027-11-07 01:30:00.000Z', 'America/New_York', '2027-11-07T05:30:00.000Z'],
    ['inside London autumn overlap', '2027-10-31 01:30:00.000Z', 'Europe/London', '2027-10-31T00:30:00.000Z'],
    [
      'inside Lord Howe spring-forward gap',
      '2027-10-03 02:15:00.000Z',
      'Australia/Lord_Howe',
      '2027-10-02T15:45:00.000Z',
    ],
    ['inside Lord Howe autumn overlap', '2027-04-04 01:45:00.000Z', 'Australia/Lord_Howe', '2027-04-03T14:45:00.000Z'],
    ['Kathmandu at +5:45', '2027-04-10 08:15:00.000Z', 'Asia/Kathmandu', '2027-04-10T02:30:00.000Z'],
    ['Kiritimati at +14', '2027-04-10 08:15:00.000Z', 'Pacific/Kiritimati', '2027-04-09T18:15:00.000Z'],
  ])('converts %s as the backend does', (_name, value, zone, want) => {
    for (const browser of browserZones) {
      vi.stubEnv('TZ', browser);
      expect(at(value, zone)).toBe(want);
    }
    vi.unstubAllEnvs();
  });

  it('reads a wall-clock time as well as a stored value', () => {
    expect(at('2027-04-10T08:15:00', 'Europe/Paris')).toBe('2027-04-10T06:15:00.000Z');
  });

  it('leaves a time without a known zone floating', () => {
    expect(instant('2027-04-10 08:15:00.000Z', undefined)).toBeUndefined();
    expect(instant('2027-04-10 08:15:00.000Z', '')).toBeUndefined();
    expect(instant('2027-04-10 08:15:00.000Z', 'Not/AZone')).toBeUndefined();
    expect(instant(undefined, 'Europe/Paris')).toBeUndefined();
  });
});

describe('instant, in a browser whose own clocks are changing', () => {
  // Hour by hour over the days New York and London change their clocks, read in
  // a browser there and in one that never changes them
  it.each([
    ['America/New_York', '2027-03-12'],
    ['Europe/London', '2027-03-26'],
    ['America/Havana', '2027-03-12'],
  ])('gives the same answers in %s as in UTC', (browser, from) => {
    const zones = [
      'America/New_York',
      'Europe/London',
      'Europe/Paris',
      'Asia/Kathmandu',
      'Asia/Tokyo',
      'America/Havana',
    ];
    const start = Date.parse(`${from}T00:00:00Z`);
    const read = (tz: string) => {
      vi.stubEnv('TZ', tz);
      const answers = zones.flatMap((zone) =>
        Array.from({ length: 4 * 24 * 4 }, (_, quarter) =>
          instant(new Date(start + quarter * 15 * 60_000).toISOString(), zone)?.valueOf()
        )
      );
      vi.unstubAllEnvs();
      return answers;
    };
    expect(read(browser)).toEqual(read('UTC'));
  });
});

describe('minutesBetween', () => {
  it('measures a flight across zones', () => {
    expect(minutesBetween('2027-04-10T18:00:00', 'America/New_York', '2027-04-11T07:30:00', 'Europe/Paris')).toBe(450);
  });

  it('counts the extra hour of an overnight train across the autumn change', () => {
    expect(minutesBetween('2027-11-06T23:00:00', 'America/New_York', '2027-11-07T05:00:00', 'America/New_York')).toBe(
      420
    );
    expect(travelMinutes('2027-11-06T23:00:00', '2027-11-07T05:00:00', 'America/New_York', 'America/New_York')).toBe(
      420
    );
  });

  it('does not guess without both zones', () => {
    expect(minutesBetween('2027-04-10T18:00:00', undefined, '2027-04-11T07:30:00', 'Europe/Paris')).toBeUndefined();
  });
});
