import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import {
  cruiseEventsOn,
  cruiseOf,
  isCruise,
  newPortCall,
  portCallsToSave,
} from '@src/lib/cruise.ts';

import type { Place, Transportation } from '@src/types/trips.ts';

const booking = (metadata: unknown, type = 'cruise') => ({ type, metadata }) as Transportation;
const cozumel = { id: 'p1', name: 'Cozumel', latitude: '20.5', longitude: '-86.9' } as Place;

describe('cruiseOf', () => {
  it('goes by the type alone, so boats and other bookings are not cruises', () => {
    expect(isCruise(booking({ ship: 'Aurora', portCalls: [{ place: cozumel }] }, 'boat'))).toBe(false);
    expect(isCruise(booking({}, 'train'))).toBe(false);
    expect(isCruise(undefined)).toBe(false);
    expect(cruiseOf(booking({ ship: 'Aurora' }, 'boat'))).toBeUndefined();
    expect(isCruise(booking(null))).toBe(true);
  });

  it('reads the ship and cabin, and copes with missing ports and ports without a place', () => {
    expect(cruiseOf(booking({ ship: 'Aurora', cabin: '8234' }))).toEqual({ ship: 'Aurora', cabin: '8234', portCalls: [] });
    expect(cruiseOf(booking(null))?.portCalls).toEqual([]);
    expect(cruiseOf(booking({ portCalls: 'none' }))?.portCalls).toEqual([]);
    expect(cruiseOf(booking({ portCalls: [null, {}, { place: cozumel }] }))?.portCalls).toHaveLength(1);
  });
});

describe('portCallsToSave', () => {
  it('orders the ports by arrival and keeps the times as they were picked', () => {
    const saved = portCallsToSave([
      newPortCall({ place: { ...cozumel, name: 'Belize City' }, arrival: '2027-03-10 09:00:00', tender: true }),
      newPortCall({ place: cozumel, arrival: '2027-03-08 08:00:00', allAboard: '2027-03-08 16:30:00' }),
    ]);
    expect(saved.map((call) => call.place.name)).toEqual(['Cozumel', 'Belize City']);
    expect(saved[0]).toMatchObject({ arrival: '2027-03-08T08:00:00Z', allAboard: '2027-03-08T16:30:00Z' });
    expect(saved[1]).toMatchObject({ allAboard: '', tender: true });
  });

  it('drops the parts of a search result that would fill the metadata', () => {
    const [call] = portCallsToSave([
      newPortCall({ place: { ...cozumel, translations: { fr: 'x'.repeat(5000) } } as Place, arrival: '2027-03-08 08:00:00' }),
    ]);
    expect(call.place).not.toHaveProperty('translations');
    expect(call.place.latitude).toBe('20.5');
  });

  it('saves a port without its time zone, since port times are ship time', () => {
    const [call] = portCallsToSave([
      newPortCall({ place: { ...cozumel, timezone: 'America/Cancun' }, arrival: '2027-03-08 08:00:00' }),
    ]);
    expect(call.place).not.toHaveProperty('timezone');
    expect(call.place).toMatchObject({ id: 'p1', name: 'Cozumel', latitude: '20.5', longitude: '-86.9' });
  });
});

describe('cruiseEventsOn', () => {
  const call = (name: string, arrival: string, allAboard = '') => ({ place: { id: name, name }, arrival, allAboard });
  const sailing = (portCalls: unknown[]) =>
    ({
      type: 'cruise',
      departureTime: '2027-01-25T16:00:00',
      arrivalTime: '2027-01-31T08:00:00',
      metadata: { portCalls },
    }) as unknown as Transportation;
  const week = sailing([
    call('Cozumel', '2027-01-27T08:00:00Z', '2027-01-27T16:30:00Z'),
    call('Belize City', '2027-01-28T09:00:00Z', '2027-01-29T14:00:00Z'),
  ]);
  const types = (cruise: Transportation, day: string) => cruiseEventsOn(cruise, dayjs(day)).map((e) => e.type);

  it('tells ports from days at sea, and leaving from coming back', () => {
    expect(types(week, '2027-01-24')).toEqual([]);
    expect(types(week, '2027-01-25')).toEqual(['departs']);
    expect(cruiseEventsOn(week, dayjs('2027-01-26'))).toEqual([{ type: 'on_board', atSea: true }]);
    expect(cruiseEventsOn(week, dayjs('2027-01-27'))).toMatchObject([
      { type: 'port', arrival: '2027-01-27T08:00:00', allAboard: '2027-01-27T16:30:00' },
    ]);
    expect(types(week, '2027-01-31')).toEqual(['returns']);
    expect(types(week, '2027-02-01')).toEqual([]);
  });

  it('shows a port on both days when the ship stays the night', () => {
    expect(cruiseEventsOn(week, dayjs('2027-01-28'))).toMatchObject([{ type: 'port', allAboard: undefined }]);
    expect(cruiseEventsOn(week, dayjs('2027-01-29'))).toMatchObject([
      { type: 'port', arrival: undefined, allAboard: '2027-01-29T14:00:00' },
    ]);
  });

  it('does not say at sea when no ports were entered', () => {
    expect(cruiseEventsOn(sailing([]), dayjs('2027-01-27'))).toEqual([{ type: 'on_board', atSea: false }]);
  });

  it('lists two ports on one day, and a port on the day of the return, in order', () => {
    const busy = sailing([
      call('B', '2027-01-27T14:00:00Z'),
      call('A', '2027-01-27T07:00:00Z', '2027-01-27T11:00:00Z'),
      call('C', '2027-01-31T06:00:00Z'),
    ]);
    const names = cruiseEventsOn(busy, dayjs('2027-01-27')).map((e) => e.type === 'port' && e.call.place.name);
    expect(names).toEqual(['A', 'B']);
    expect(types(busy, '2027-01-31')).toEqual(['port', 'returns']);
  });
});
