import { describe, expect, it } from 'vitest';

import { arrivalZone, departureZone, outdatedZones, stayZone } from '@src/lib/bookingZones';

describe('booking zones', () => {
  it("reads the booking's own zones first, then those of its places", () => {
    const metadata = { origin: { timezone: 'Europe/Paris' }, destination: { timezone: 'Europe/Rome' } };
    expect(departureZone({ departureTimezone: 'Asia/Tokyo', metadata })).toBe('Asia/Tokyo');
    expect(departureZone({ departureTimezone: '', metadata })).toBe('Europe/Paris');
    expect(arrivalZone({ metadata })).toBe('Europe/Rome');
    expect(stayZone({ metadata: { place: { timezone: 'Asia/Seoul' } } })).toBe('Asia/Seoul');
    expect(stayZone({ timezone: 'Asia/Tokyo' })).toBe('Asia/Tokyo');
    expect(stayZone({ metadata: { place: 'typed by hand' } })).toBeUndefined();
  });
});

describe('outdatedZones', () => {
  const flight = {
    origin: 'CDG',
    departureTimezone: 'Europe/Paris',
    arrivalTimezone: 'Europe/Rome',
    metadata: { origin: { id: 'cdg' }, reservation: 'A' },
  };

  it('clears the zones of a booking moved while offline', () => {
    const cleared = { departureTimezone: undefined, arrivalTimezone: undefined };
    expect(outdatedZones(flight, { origin: 'HND' })).toEqual(cleared);
    expect(outdatedZones(flight, { metadata: { origin: { id: 'hnd' }, reservation: 'A' } })).toEqual(cleared);
  });

  it('keeps them when something else changed', () => {
    expect(outdatedZones(flight, { metadata: { origin: { id: 'cdg' }, reservation: 'B' } })).toEqual({});
    expect(outdatedZones(flight, { departureTime: '2027-01-01 10:00:00Z', origin: 'CDG' })).toEqual({});
  });
});
