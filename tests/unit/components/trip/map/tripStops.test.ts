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

describe('stations', () => {
  it('belong to their city like its airport, so the route goes the same way', () => {
    const gareDeLyon: LatLng = [48.8443, 2.3737];
    const partDieu: LatLng = [45.7606, 4.8599];
    const markers = [
      ...journey('train', '2027-05-03T10:00:00', gareDeLyon, partDieu),
      ...journey('flight', '2027-05-05T10:00:00', LYON, LISBON),
    ];
    expect(routeOf([paris, lyon, lisbon], markers)).toEqual(['Paris', 'train', 'Lyon', 'flight', 'Lisbon']);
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

  describe('on a road trip', () => {
    const KEF: LatLng = [63.985, -22.6056];
    const VIK: LatLng = [63.4186, -19.006];
    const HOFN: LatLng = [64.2539, -15.2121];
    const iceland = [place('Reykjavík', [64.1355, -21.8954]), place('Vík', VIK), place('Höfn', HOFN)];
    const flights = [
      ...journey('out', '2027-05-07T16:10', JFK, KEF),
      ...journey('home', '2027-05-16T16:40', KEF, JFK),
    ];

    it('puts the flight home after the stops people stay at', () => {
      const stays = [
        stay('cabin', VIK, '2027-05-09T15:00', '2027-05-11T11:00'),
        stay('guesthouse', HOFN, '2027-05-11T15:00', '2027-05-12T11:00'),
      ];
      expect(routeOf(iceland, [...flights, ...stays])).toEqual(['out', 'Reykjavík', 'Vík', 'Höfn', 'home']);
    });

    it('puts the way home last before anything is planned, also with a connection', () => {
      const LHR: LatLng = [51.47, -0.4543];
      expect(routeOf(iceland, flights)).toEqual(['out', 'Reykjavík', 'Vík', 'Höfn', 'home']);
      expect(
        routeOf(iceland, [
          ...journey('out', '2027-05-07', JFK, KEF),
          ...journey('first', '2027-05-16', KEF, LHR),
          ...journey('second', '2027-05-17', LHR, JFK),
        ])
      ).toEqual(['out', 'Reykjavík', 'Vík', 'Höfn', 'first', 'second']);
    });

    it('goes to the first stop from an airport that is nearer to the second', () => {
      const KIX: LatLng = [34.4347, 135.244];
      const kyoto: LatLng = [35.0211, 135.7538];
      const nara: LatLng = [34.6851, 135.8049];
      expect(
        routeOf(
          [place('Kyoto', kyoto), place('Nara', nara)],
          [
            ...journey('out', '2027-05-01T13:35', JFK, KIX),
            ...journey('home', '2027-05-09T18:20', KIX, JFK),
            stay('ryokan', kyoto, '2027-05-02T15:00', '2027-05-08T11:00'),
            marker('deer', nara, { startTime: '2027-05-06T10:00' }),
          ]
        )
      ).toEqual(['out', 'Kyoto', 'Nara', 'home']);
    });

    it('leaves what comes after a journey behind it', () => {
      // Stayed at later
      expect(
        routeOf(
          [paris, lisbon],
          [
            ...journey('in', '2027-05-01', JFK, CDG),
            ...journey('to Madrid', '2027-05-08', CDG, [40.4719, -3.5626]),
            stay('hotel', LISBON, '2027-05-10', '2027-05-12'),
          ]
        )
      ).toEqual(['in', 'Paris', 'to Madrid', 'Lisbon']);
      // Nothing planned, and near where the flight home lands
      expect(routeOf([...iceland, place('Boston', [42.36, -71.06])], flights)).toEqual([
        'out',
        'Reykjavík',
        'Vík',
        'Höfn',
        'home',
        'Boston',
      ]);
    });

    it('does not take the first stay in a city for the second visit', () => {
      const GENEVA: LatLng = [46.2381, 6.109];
      const stays = [
        stay('marais', PARIS, '2027-05-01', '2027-05-03'),
        stay('presquile', LYON, '2027-05-03', '2027-05-07'),
      ];
      expect(
        routeOf(
          [paris, lyon, paris],
          [
            ...journey('in', '2027-05-01', JFK, CDG),
            ...journey('there', '2027-05-04', LYON, GENEVA),
            ...journey('back', '2027-05-05', GENEVA, LYON),
            ...journey('home', '2027-05-09', CDG, JFK),
            ...stays,
          ]
        )
      ).toEqual(['in', 'Paris', 'Lyon', 'there', 'back', 'Paris', 'home']);
    });

    it('waits for the journey that gets there, also with a hotel from the night before', () => {
      expect(
        routeOf(
          [paris],
          [
            ...journey('one', '2027-05-04T01:00', JFK, [51.47, -0.4543]),
            ...journey('two', '2027-05-04T09:00', [51.47, -0.4543], CDG),
            stay('hotel', PARIS, '2027-05-03T15:00', '2027-05-06T11:00'),
          ]
        )
      ).toEqual(['one', 'two', 'Paris']);
    });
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

describe('cruises at the stops', () => {
  const TAMPA: LatLng = [27.95, -82.46];
  const COZUMEL: LatLng = [20.5, -86.95];
  const tampa = place('Tampa', TAMPA);
  const cozumel = place('Cozumel', COZUMEL);
  const cruise = (more: Partial<TripMapMarker>, position: LatLng) =>
    marker('c1', position, { entryType: 'transportation', kind: 'cruise', name: 'Aurora', ...more });

  it('puts where a cruise sets sail with the stop it leaves from, and its ports of call among the entries', () => {
    const leaves = cruise({ role: 'origin', key: 'c1-origin', startTime: '2027-02-06T16:00:00' }, TAMPA);
    const returns = cruise({ role: 'destination', key: 'c1-destination' }, TAMPA);
    const calls = cruise({ key: 'c1-port-0', startTime: '2027-02-08T08:00:00' }, COZUMEL);
    const [atTampa, atCozumel] = buildTripStops([tampa, cozumel], [leaves, returns, calls]);

    expect(atTampa.departures).toEqual([leaves]);
    expect(atTampa.entries).toEqual([]);
    expect(atCozumel.departures).toEqual([]);
    expect(atCozumel.entries).toEqual([calls]);
  });

  it('leaves the departures of flights out', () => {
    const [atParis] = buildTripStops([paris], journey('f1', '2027-02-06T10:00:00', CDG, JFK));
    expect(atParis.departures).toEqual([]);
  });
});
