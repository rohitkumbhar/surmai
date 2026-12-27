import { describe, expect, it } from 'vitest';

import { bend, buildRoute, buildTripStops, exploreLink, isAtStop } from '@src/components/trip/map/tripStops';

import type { LatLng, TripMapMarker } from '@src/components/trip/map/tripMapData';
import type { Place, Trip } from '@src/types/trips';

const place = (name: string, position?: LatLng): Place =>
  ({ id: name, name, latitude: position && String(position[0]), longitude: position && String(position[1]) }) as Place;

const PARIS: LatLng = [48.8566, 2.3522];
const CDG: LatLng = [49.0128, 2.55];
const LYON: LatLng = [45.764, 4.8357];
const LISBON: LatLng = [38.7223, -9.1393];
const JFK: LatLng = [40.6398, -73.7789];

const paris = place('Paris', PARIS);
const lyon = place('Lyon', LYON);
const lisbon = place('Lisbon', LISBON);

const marker = (id: string, position: LatLng, more: Partial<TripMapMarker> = {}): TripMapMarker => ({
  id,
  key: `${id}-${more.role || 'place'}`,
  entryType: 'activity',
  kind: 'activity',
  name: id,
  role: 'place',
  position,
  ...more,
});
const stay = (id: string, position: LatLng, startTime: string, endTime: string) =>
  marker(id, position, { entryType: 'lodging', kind: 'hotel', startTime, endTime });
const journey = (id: string, startTime: string, from?: LatLng, to?: LatLng): TripMapMarker[] => [
  ...(from ? [marker(id, from, { entryType: 'transportation', kind: 'flight', role: 'origin', startTime })] : []),
  ...(to ? [marker(id, to, { entryType: 'transportation', kind: 'flight', role: 'destination', startTime })] : []),
];

const routeOf = (destinations: Place[], markers: TripMapMarker[]) =>
  buildRoute(buildTripStops(destinations, markers), markers).map((item) =>
    item.type === 'stop' ? item.stop.destination.name : item.journey.id
  );

describe('buildTripStops', () => {
  it('gives each destination what is planned around it, in order of time', () => {
    const stops = buildTripStops(
      [paris, place('Atlantis'), lisbon],
      [
        marker('louvre', [48.8606, 2.3376], { startTime: '2027-05-05T10:00:00' }),
        stay('lutetia', [48.8511, 2.3275], '2027-05-04T15:00:00', '2027-05-06T11:00:00'),
        stay('marais', [48.859, 2.36], '2027-05-06T15:00:00', '2027-05-08T11:00:00'),
        marker('on the way', [43, -3]),
        ...journey('flight', '2027-05-03T19:30:00', JFK, CDG),
      ]
    );
    expect(stops.map((stop) => [stop.number, stop.entries.map((entry) => entry.id)])).toEqual([
      [1, ['lutetia', 'louvre', 'marais']],
      [2, []],
      [3, []],
    ]);
    expect(stops[0].stay).toEqual({ from: '2027-05-04T15:00:00', to: '2027-05-08T11:00:00' });
    expect(stops[1].position).toBeUndefined();
    expect(stops[2].stay).toBeUndefined();
  });

  it('gives something between two destinations to the nearer one', () => {
    const versailles = place('Versailles', [48.8049, 2.1204]);
    const stops = buildTripStops([paris, versailles], [marker('palace', [48.8048, 2.1203])]);
    expect(stops.map((stop) => stop.entries.length)).toEqual([0, 1]);
  });

  it('knows which pins a destination stands for', () => {
    const stops = buildTripStops([paris], []);
    expect(isAtStop(stops, marker('louvre', [48.8606, 2.3376]))).toBe(true);
    expect(isAtStop(stops, marker('lyon', LYON))).toBe(false);
    const [from, to] = journey('flight', '', JFK, CDG);
    expect([isAtStop(stops, from), isAtStop(stops, to)]).toEqual([false, true]);
    expect(isAtStop(buildTripStops([place('Atlantis')], []), from)).toBe(false);
  });
});

describe('buildRoute', () => {
  it('puts the journey that arrives at a destination before it', () => {
    expect(
      routeOf(
        [paris, lisbon],
        [
          ...journey('home', '2027-05-12', LISBON, JFK),
          ...journey('out', '2027-05-03', JFK, CDG),
          ...journey('on', '2027-05-08', CDG, LISBON),
        ]
      )
    ).toEqual(['out', 'Paris', 'on', 'Lisbon', 'home']);
  });

  it('keeps connections together and destinations nobody booked a way to', () => {
    const LHR: LatLng = [51.47, -0.4543];
    expect(
      routeOf(
        [paris, lyon, lisbon],
        [
          ...journey('one', '2027-05-03', JFK, LHR),
          ...journey('two', '2027-05-04', LHR, CDG),
          ...journey('three', '2027-05-08', LYON, LISBON),
        ]
      )
    ).toEqual(['one', 'two', 'Paris', 'Lyon', 'three', 'Lisbon']);
  });

  it('starts at a destination the first journey leaves from', () => {
    expect(routeOf([paris, lyon], journey('train', '2027-05-03', PARIS, LYON))).toEqual(['Paris', 'train', 'Lyon']);
  });

  it('visits a city twice, and does not take a ride within it for the second visit', () => {
    expect(
      routeOf(
        [paris, lyon, paris],
        [
          ...journey('in', '2027-05-01', JFK, CDG),
          ...journey('taxi', '2027-05-02', CDG, PARIS),
          ...journey('down', '2027-05-03', PARIS, LYON),
          ...journey('up', '2027-05-05', LYON, PARIS),
        ]
      )
    ).toEqual(['in', 'Paris', 'taxi', 'down', 'Lyon', 'up', 'Paris']);
  });

  it('lists destinations without journeys, and journeys without a known end', () => {
    expect(routeOf([paris, lisbon], [])).toEqual(['Paris', 'Lisbon']);
    expect(routeOf([], journey('flight', '2027-05-01', JFK))).toEqual(['flight']);
  });
});

describe('exploreLink', () => {
  it('opens the first destination with coordinates', () => {
    const trip = { id: 't1', destinations: [place('Atlantis'), paris] } as unknown as Trip;
    expect(exploreLink(trip)).toBe('/trips/t1?stop=2#map');
    expect(exploreLink({ ...trip, destinations: undefined })).toBe('/trips/t1#map');
  });
});

describe('bend', () => {
  it('goes from one end to the other, on another side on the way back', () => {
    const out = bend(PARIS, LISBON);
    expect(out[0]).toEqual(PARIS);
    expect(out[32][0]).toBeCloseTo(LISBON[0]);
    expect(out[32][1]).toBeCloseTo(LISBON[1]);
    expect(Math.abs(out[16][0] - bend(LISBON, PARIS)[16][0])).toBeGreaterThan(1);
  });
});
