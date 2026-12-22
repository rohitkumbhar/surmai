import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { countryCodeFor } from '@src/lib/countries';
import {
  costPerTrip,
  countriesOf,
  daysAway,
  daysPerMonth,
  distanceKm,
  flightRoutes,
  modesOf,
  newCountries,
  perYear,
  placesOf,
  staysOf,
} from '@src/pages/TravelBoard/boardStats';

import type { Lodging, Transportation, Trip } from '@src/types/trips';

const trip = (id: string, start: string, end: string, destinations: Record<string, unknown>[] = []) =>
  ({ id, name: id, startDate: `${start}T00:00:00`, endDate: `${end}T23:59:59`, destinations }) as unknown as Trip;

const SEA = { iataCode: 'SEA', name: 'Seattle', latitude: '47.45', longitude: '-122.31' };
const LIS = { iataCode: 'LIS', name: 'Lisbon', latitude: '38.78', longitude: '-9.14' };
const flight = (origin: unknown, destination: unknown, hours = 10) =>
  ({
    type: 'flight',
    origin: 'A',
    destination: 'B',
    departureTime: '2026-06-01T08:00:00',
    arrivalTime: dayjs('2026-06-01T08:00:00').add(hours, 'hour').format('YYYY-MM-DDTHH:mm:ss'),
    metadata: { origin, destination },
  }) as unknown as Transportation;

describe('distanceKm', () => {
  it('measures along the Earth', () => {
    // Seattle to Lisbon is about 8,440 km
    expect(Math.round(distanceKm({ lat: 47.45, lng: -122.31 }, { lat: 38.78, lng: -9.14 }) / 100) * 100).toBe(8400);
  });
});

describe('flightRoutes', () => {
  it('makes one route of a flight and its return, and counts both flights', () => {
    const { routes, km, unknown } = flightRoutes([flight(SEA, LIS), flight(LIS, SEA), flight('Paris', 'Rome')]);
    expect(routes).toHaveLength(1);
    expect(routes[0].flights).toBe(2);
    expect(Math.round(km)).toBe(Math.round(routes[0].km * 2));
    // a flight saved without its airports' coordinates is counted apart
    expect(unknown).toBe(1);
  });

  it('leaves out journeys that are not flights', () => {
    expect(flightRoutes([{ ...flight(SEA, LIS), type: 'train' } as Transportation]).routes).toEqual([]);
  });
});

describe('daysAway', () => {
  it('counts a day once when trips overlap, and only the days inside a period', () => {
    const trips = [trip('a', '2026-03-01', '2026-03-05'), trip('b', '2026-03-04', '2026-03-06')];
    expect(daysAway(trips).size).toBe(6);
    expect(daysAway(trips, { from: dayjs('2026-03-05'), to: dayjs('2026-04-01') }).size).toBe(2);
  });

  it('spreads the days over the months they fall in', () => {
    const days = daysAway([trip('a', '2026-01-30', '2026-02-02'), trip('b', '2025-12-31', '2026-01-01')]);
    const months = daysPerMonth(days, 2026);
    expect(months[0]).toBe(3);
    expect(months[1]).toBe(2);
    expect(months.reduce((a, b) => a + b)).toBe(5);
  });
});

describe('perYear', () => {
  it('counts trips and days by the year each trip starts', () => {
    expect(perYear([trip('a', '2027-01-01', '2027-01-02'), trip('b', '2026-12-30', '2027-01-02')])).toEqual([
      { year: 2026, trips: 1, days: 4 },
      { year: 2027, trips: 1, days: 2 },
    ]);
  });
});

describe('countriesOf', () => {
  const lisbon = { id: 'l', name: 'Lisbon', countryName: 'Portugal', latitude: '38.7', longitude: '-9.1' };
  const sintra = { id: 's', name: 'Sintra', countryName: 'Portugal', latitude: '38.8', longitude: '-9.4' };
  const kyoto = { id: 'k', name: 'Kyoto', countryName: 'Japan', latitude: '35.0', longitude: '135.8' };

  it('counts a trip once for each country, most days first, with the places', () => {
    const countries = countriesOf([
      trip('a', '2026-01-01', '2026-01-03', [lisbon, sintra]),
      trip('b', '2026-02-01', '2026-02-10', [kyoto]),
    ]);
    expect(countries.map((country) => [country.code, country.days, country.trips, country.places])).toEqual([
      ['JP', 10, 1, ['Kyoto']],
      ['PT', 3, 1, ['Lisbon', 'Sintra']],
    ]);
  });

  it('says how many countries are new', () => {
    const now = countriesOf([
      trip('a', '2026-01-01', '2026-01-03', [lisbon]),
      trip('b', '2026-02-01', '2026-02-02', [kyoto]),
    ]);
    expect(newCountries(now, [trip('old', '2025-01-01', '2025-01-02', [sintra])])).toBe(1);
  });

  it('leaves a place saved without a location off the map, rather than at 0°, 0°', () => {
    const losAngeles = { id: 'la', name: 'Los Angeles', countryName: 'United States', latitude: '', longitude: '' };
    expect(placesOf([trip('a', '2026-01-01', '2026-01-03', [losAngeles])])).toEqual([]);
    expect(flightRoutes([flight({ iataCode: 'LAX', latitude: '', longitude: '' }, LIS)]).unknown).toBe(1);
  });

  it('puts every place with coordinates on the map once, with its trips', () => {
    const places = placesOf([
      trip('a', '2026-01-01', '2026-01-03', [lisbon]),
      trip('b', '2026-02-01', '2026-02-02', [lisbon]),
    ]);
    expect(places).toHaveLength(1);
    expect(places[0].trips.map((entry) => entry.id)).toEqual(['a', 'b']);
  });
});

describe('countryCodeFor', () => {
  it('finds the code of a country named in English, and the names the datasets use', () => {
    expect(countryCodeFor('Portugal')).toBe('PT');
    expect(countryCodeFor('United States')).toBe('US');
    expect(countryCodeFor('Czech Republic')).toBe('CZ');
    expect(countryCodeFor('Narnia')).toBeUndefined();
  });
});

describe('modesOf and staysOf', () => {
  it('adds up time by way of travel, most first, with the longest journey', () => {
    const modes = modesOf([
      flight(SEA, LIS, 10),
      flight(LIS, SEA, 11),
      { ...flight(null, null, 1), type: 'train' } as Transportation,
      { ...flight(null, null, 48), type: 'rental_car' } as Transportation,
    ]);
    expect(modes.map((mode) => [mode.type, mode.journeys, mode.minutes])).toEqual([
      ['flight', 2, 1260],
      ['train', 1, 60],
    ]);
    expect(modes[0].longest?.minutes).toBe(660);
  });

  it('adds up nights by kind of stay, with the longest stay', () => {
    const stay = (type: string, name: string, start: string, end: string) =>
      ({ type, name, startDate: `${start}T15:00:00`, endDate: `${end}T11:00:00` }) as unknown as Lodging;
    const stays = staysOf([
      stay('hotel', 'A', '2026-01-01', '2026-01-03'),
      stay('hotel', 'B', '2026-02-01', '2026-02-06'),
      stay('', 'C', '2026-03-01', '2026-03-02'),
    ]);
    expect(stays.map((entry) => [entry.type, entry.stays, entry.nights])).toEqual([
      ['hotel', 2, 7],
      ['other', 1, 1],
    ]);
    expect(stays[0].longest).toEqual({ name: 'B', nights: 5 });
  });
});

describe('costPerTrip', () => {
  it('adds up the converted amounts by trip, leaving out the ones with no rate', () => {
    const costs = costPerTrip(
      [
        { id: 'e1', trip: 'a' },
        { id: 'e2', trip: 'a' },
        { id: 'e3', trip: 'b' },
      ],
      { e1: { value: 10 }, e2: { value: 5 } }
    );
    expect(costs.get('a')).toBe(15);
    expect(costs.get('b')).toBeUndefined();
  });
});
