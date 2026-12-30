import { describe, expect, it } from 'vitest';

import { cruiseTimesAt, unplacedName } from '@src/components/trip/map/tripMapLabels';

import type { TripMapMarker, UnplacedEntry } from '@src/components/trip/map/tripMapData';
import type { User } from '@src/types/auth';
import type { TFunction } from 'i18next';

// Fills in the English text the way i18next does
const t = ((_key: string, fallback: string, values: Record<string, string> = {}) =>
  fallback.replace(/{{(\w+)}}/g, (_match, name: string) => values[name])) as unknown as TFunction;

const entry = (overrides: Partial<UnplacedEntry> = {}): UnplacedEntry => ({
  id: 'c1',
  entryType: 'transportation',
  kind: 'cruise',
  name: 'Oasis of the Seas',
  missing: 'origin',
  ...overrides,
});

describe('unplacedName', () => {
  it('names the port of a cruise and its part in the cruise', () => {
    expect(unplacedName(t, entry({ port: { name: 'Tampa', role: 'embarkation' } }))).toBe(
      'Oasis of the Seas: Tampa (embarkation)'
    );
    expect(unplacedName(t, entry({ missing: 'destination', port: { name: 'Tampa', role: 'disembarkation' } }))).toBe(
      'Oasis of the Seas: Tampa (disembarkation)'
    );
    expect(unplacedName(t, entry({ missing: 'place', port: { name: 'Cozumel', role: 'call' } }))).toBe(
      'Oasis of the Seas: Cozumel'
    );
  });

  it('gives the name alone for everything else', () => {
    expect(unplacedName(t, entry({ kind: 'flight', name: 'JFK → LAX' }))).toBe('JFK → LAX');
  });
});

describe('cruiseTimesAt', () => {
  const user = { timeFormat: '12' } as User;
  const at = (more: Partial<TripMapMarker>): TripMapMarker => ({
    id: 'c1',
    key: 'c1-port-0',
    entryType: 'transportation',
    kind: 'cruise',
    name: 'Aurora',
    role: 'place',
    position: [20.5, -86.95],
    ...more,
  });

  it('gives the day of a port call and the time from arrival to all aboard', () => {
    const call = at({ startTime: '2027-02-08T08:00:00', endTime: '2027-02-08T17:00:00' });
    expect(cruiseTimesAt(t, { entries: [call], departures: [] }, user)).toEqual(['Mon, Feb 8 · 8:00 AM – 5:00 PM']);
  });

  it('gives both days of a night in port, and the arrival alone without all aboard', () => {
    const overnight = at({ startTime: '2027-02-08T08:00:00', endTime: '2027-02-09T14:00:00' });
    const arrival = at({ key: 'c1-port-1', startTime: '2027-02-11T07:30:00' });
    expect(cruiseTimesAt(t, { entries: [arrival, overnight], departures: [] }, user)).toEqual([
      'Mon, Feb 8 · 8:00 AM – Tue, Feb 9 · 2:00 PM',
      'Thu, Feb 11 · 7:30 AM',
    ]);
  });

  it('gives when a cruise sets sail from its port, before the calls there', () => {
    const leaves = at({ key: 'c1-origin', role: 'origin', startTime: '2027-02-06T16:00:00' });
    const call = at({ startTime: '2027-02-12T09:00:00', endTime: '2027-02-12T13:00:00' });
    expect(cruiseTimesAt(t, { entries: [call], departures: [leaves] }, user)).toEqual([
      'Sat, Feb 6 · Departs 4:00 PM',
      'Fri, Feb 12 · 9:00 AM – 1:00 PM',
    ]);
  });

  it('gives nothing for a stop no cruise goes to', () => {
    const activity = at({ entryType: 'activity', kind: 'activity', startTime: '2027-02-08T08:00:00' });
    const ferry = at({ kind: 'boat', startTime: '2027-02-08T08:00:00' });
    expect(cruiseTimesAt(t, { entries: [activity, ferry], departures: [] }, user)).toEqual([]);
  });
});
