import { describe, expect, it } from 'vitest';

import {
  boundsOf,
  buildTripMapData,
  destinationPositions,
  entryLink,
  parseCoordinate,
  toLatLng,
  transportationName,
} from '@src/components/trip/map/tripMapData';

import type { Activity, Lodging, Transportation } from '@src/types/trips';

const jfk = { name: 'John F Kennedy International', iataCode: 'JFK', latitude: '40.6398', longitude: '-73.7789' };
const lax = { name: 'Los Angeles International', iataCode: 'LAX', latitude: 33.9425, longitude: -118.408 };

const aTransportation = (overrides: Partial<Transportation>): Transportation =>
  ({
    id: 'tr1',
    type: 'flight',
    origin: 'JFK',
    destination: 'LAX',
    departureTime: '2026-06-01 09:00:00.000Z',
    arrivalTime: '2026-06-01 12:00:00.000Z',
    trip: 'trip1',
    cost: { value: 0, currency: 'USD' },
    metadata: {},
    ...overrides,
  }) as Transportation;

const aLodging = (overrides: Partial<Lodging>): Lodging =>
  ({
    id: 'lo1',
    type: 'hotel',
    name: 'Hotel Sunset',
    startDate: '2026-06-01 15:00:00.000Z',
    endDate: '2026-06-04 11:00:00.000Z',
    trip: 'trip1',
    ...overrides,
  }) as Lodging;

const anActivity = (overrides: Partial<Activity>): Activity =>
  ({
    id: 'ac1',
    name: 'Getty Center',
    description: '',
    startDate: '2026-06-02 10:00:00.000Z',
    trip: 'trip1',
    ...overrides,
  }) as Activity;

describe('parseCoordinate', () => {
  it('reads numbers and numeric strings', () => {
    expect(parseCoordinate(12.5, 90)).toBe(12.5);
    expect(parseCoordinate(' -73.7789 ', 180)).toBe(-73.7789);
    expect(parseCoordinate('0', 90)).toBe(0);
  });

  it('rejects what is not a coordinate', () => {
    expect(parseCoordinate(undefined, 90)).toBeUndefined();
    expect(parseCoordinate(null, 90)).toBeUndefined();
    expect(parseCoordinate('', 90)).toBeUndefined();
    expect(parseCoordinate('north', 90)).toBeUndefined();
    expect(parseCoordinate({}, 90)).toBeUndefined();
    expect(parseCoordinate(Number.NaN, 90)).toBeUndefined();
    expect(parseCoordinate(91, 90)).toBeUndefined();
    expect(parseCoordinate('-181', 180)).toBeUndefined();
  });
});

describe('toLatLng', () => {
  it('reads a place, an airport or a point', () => {
    expect(toLatLng(jfk)).toEqual([40.6398, -73.7789]);
    expect(toLatLng(lax)).toEqual([33.9425, -118.408]);
  });

  it('treats 0,0, half a position and non-objects as missing', () => {
    expect(toLatLng({ latitude: '0', longitude: '0' })).toBeUndefined();
    expect(toLatLng({ latitude: '10' })).toBeUndefined();
    expect(toLatLng('Paris')).toBeUndefined();
    expect(toLatLng('')).toBeUndefined();
    expect(toLatLng(undefined)).toBeUndefined();
  });

  it('keeps a place on the equator or the prime meridian', () => {
    expect(toLatLng({ latitude: 0, longitude: 32.58 })).toEqual([0, 32.58]);
    expect(toLatLng({ latitude: 51.48, longitude: 0 })).toEqual([51.48, 0]);
  });
});

describe('buildTripMapData', () => {
  it('pins both ends of a journey and draws a line between them', () => {
    const data = buildTripMapData({
      transportations: [aTransportation({ metadata: { origin: jfk, destination: lax } })],
    });

    expect(data.markers.map((m) => [m.role, m.position, m.placeName])).toEqual([
      ['origin', [40.6398, -73.7789], 'John F Kennedy International'],
      ['destination', [33.9425, -118.408], 'Los Angeles International'],
    ]);
    expect(data.routes).toHaveLength(1);
    expect(data.routes[0]).toMatchObject({ id: 'tr1', kind: 'flight', from: [40.6398, -73.7789], to: [33.9425, -118.408] });
    expect(data.markers[0].name).toBe('John F Kennedy International → Los Angeles International');
    expect(data.unplaced).toEqual([]);
  });

  it('pins a journey at the stations of its addresses, for as long as it has those addresses', () => {
    const gare = { id: 'node/1', name: 'Gare de Lyon', latitude: 48.8443, longitude: 2.3737, address: 'Gare de Lyon, Paris' };
    const metadata = {
      origin: { name: 'Paris', latitude: '48.8566', longitude: '2.3522' },
      destination: { name: 'Lyon', latitude: '45.764', longitude: '4.8357' },
      originAddress: gare.address,
      originLocation: gare,
      destinationAddress: 'Typed by hand',
      destinationLocation: { ...gare, name: 'Part-Dieu', address: 'Part-Dieu, Lyon' },
    };
    const train = { id: 't', type: 'train', origin: 'Paris', destination: 'Lyon', metadata } as unknown as Transportation;
    const { markers, routes } = buildTripMapData({ transportations: [train] });
    expect(markers.map(({ position, placeName }) => [placeName, position])).toEqual([
      ['Gare de Lyon', [48.8443, 2.3737]],
      ['Lyon', [45.764, 4.8357]],
    ]);
    expect(routes[0].from).toEqual([48.8443, 2.3737]);
  });

  it('lists the end of a journey that has no coordinates', () => {
    const data = buildTripMapData({
      transportations: [aTransportation({ type: 'train', metadata: { origin: jfk, destination: 'Somewhere' } })],
    });

    expect(data.markers).toHaveLength(1);
    expect(data.routes).toHaveLength(0);
    expect(data.unplaced).toEqual([expect.objectContaining({ id: 'tr1', missing: 'destination', kind: 'train' })]);
  });

  it('lists a journey with no coordinates at all once', () => {
    const data = buildTripMapData({ transportations: [aTransportation({ type: 'bus', metadata: {} })] });

    expect(data.markers).toHaveLength(0);
    expect(data.unplaced).toEqual([expect.objectContaining({ id: 'tr1', missing: 'place', name: 'JFK → LAX' })]);
  });

  it('pins a car rental or parking at its one place', () => {
    const data = buildTripMapData({
      transportations: [
        aTransportation({ id: 'car', type: 'rental_car', metadata: { rentalCompany: 'Hertz', place: lax } }),
        aTransportation({ id: 'park', type: 'parking', metadata: { provider: 'ParkMe' } }),
      ],
    });

    expect(data.markers).toEqual([expect.objectContaining({ id: 'car', role: 'place', name: 'Hertz' })]);
    expect(data.routes).toHaveLength(0);
    expect(data.unplaced).toEqual([expect.objectContaining({ id: 'park', missing: 'place', name: 'ParkMe' })]);
  });

  it('pins lodgings and activities with a place and lists those without', () => {
    const data = buildTripMapData({
      lodgings: [
        aLodging({ metadata: { place: { name: 'Los Angeles', latitude: '34.05', longitude: '-118.24' } } }),
        aLodging({ id: 'lo2', name: 'Cabin', type: 'camp_site', metadata: { place: '' } }),
      ],
      activities: [
        anActivity({ metadata: { place: { name: 'Brentwood', latitude: 34.078, longitude: -118.475 } } }),
        anActivity({ id: 'ac2', name: 'Beach day', startDate: '2026-06-01 08:00:00.000Z' }),
      ],
    });

    expect(data.markers.map((m) => [m.entryType, m.id, m.kind])).toEqual([
      ['lodging', 'lo1', 'hotel'],
      ['activity', 'ac1', 'activity'],
    ]);
    // listed in time order
    expect(data.unplaced.map((u) => [u.entryType, u.id])).toEqual([
      ['activity', 'ac2'],
      ['lodging', 'lo2'],
    ]);
  });

  it('pins an entry where its address is, for as long as it has that address', () => {
    const paris = { name: 'Paris', latitude: '48.8566', longitude: '2.3522' };
    const location = { id: 'way/1', name: 'Hôtel Regina', latitude: 48.864, longitude: 2.3323, address: 'Hôtel Regina, Paris' };
    const data = buildTripMapData({
      lodgings: [aLodging({ address: 'Hôtel Regina, Paris ', metadata: { place: paris, location } })],
      activities: [
        anActivity({ address: 'Somewhere else', metadata: { place: paris, location } }),
        anActivity({ id: 'ac2', address: 'Hôtel Regina, Paris', metadata: { location } }),
      ],
    });
    expect(data.markers.map((m) => [m.id, m.position, m.placeName])).toEqual([
      ['lo1', [48.864, 2.3323], 'Hôtel Regina'],
      ['ac1', [48.8566, 2.3522], 'Paris'],
      ['ac2', [48.864, 2.3323], 'Hôtel Regina'],
    ]);
  });

  it('handles nothing loaded yet', () => {
    expect(buildTripMapData({})).toEqual({ markers: [], routes: [], unplaced: [] });
  });
});

describe('transportationName', () => {
  it('names a journey by its ends, falling back to the text the user typed', () => {
    expect(transportationName(aTransportation({ metadata: { origin: jfk } }))).toBe(
      'John F Kennedy International → LAX'
    );
  });
});

describe('boundsOf', () => {
  it('spans all the points', () => {
    expect(
      boundsOf([
        [40, -73],
        [34, -118],
        [51, 0],
      ])
    ).toEqual([
      [34, -118],
      [51, 0],
    ]);
  });

  it('is undefined without points', () => {
    expect(boundsOf([])).toBeUndefined();
  });
});

describe('destinationPositions', () => {
  it('keeps the destinations that have coordinates', () => {
    expect(
      destinationPositions([
        { id: 'p', name: 'Paris', latitude: '48.85', longitude: '2.35' },
        { id: 'x', name: 'Nowhere' },
      ])
    ).toEqual([[48.85, 2.35]]);
    expect(destinationPositions(undefined)).toEqual([]);
  });
});

describe('entryLink', () => {
  it('opens the entry in its Organization section', () => {
    expect(entryLink('trip1', { id: 'ac1', entryType: 'activity' })).toBe(
      '/trips/trip1?section=activities&entry=ac1#organization'
    );
    expect(entryLink('trip1', { id: 'tr1', entryType: 'transportation' })).toBe(
      '/trips/trip1?section=transportation&entry=tr1#organization'
    );
  });
});

describe('a cruise on the map', () => {
  const at = (name: string, latitude?: string, longitude?: string) => ({ id: name, name, latitude, longitude });
  const tampa = at('Tampa', '27.9', '-82.4');
  const port = (place: unknown, day: string) => ({ place, arrival: `2026-06-${day}T08:00:00Z` });
  const cruise = (portCalls: unknown[], metadata = {}) =>
    aTransportation({
      type: 'cruise',
      metadata: { origin: tampa, destination: tampa, ship: 'Aurora', portCalls, ...metadata },
    });
  const cozumel = at('Cozumel', '20.5', '-86.9');
  const roatan = at('Roatan', '16.3', '-86.5');

  it('goes from port to port and back', () => {
    const data = buildTripMapData({ transportations: [cruise([port(cozumel, '03'), port(roatan, '04')])] });
    expect(data.routes.map(({ from, to }) => [from[0], to[0]])).toEqual([
      [27.9, 20.5],
      [20.5, 16.3],
      [16.3, 27.9],
    ]);
    expect(new Set(data.routes.map((route) => route.key)).size).toBe(3);
    expect(data.markers.filter((m) => m.role === 'place').map((m) => m.placeName)).toEqual(['Cozumel', 'Roatan']);
    expect(data.markers[0]).toMatchObject({ kind: 'cruise', name: 'Aurora' });
  });

  it('skips a port without coordinates and says which one it is', () => {
    const data = buildTripMapData({ transportations: [cruise([port(at('Typed in'), '03'), port(roatan, '04')])] });
    expect(data.routes).toHaveLength(2);
    expect(data.unplaced).toMatchObject([{ name: 'Aurora', missing: 'place', port: { name: 'Typed in', role: 'call' } }]);
  });

  it('names an embarkation or disembarkation port without coordinates', () => {
    const typedIn = at('Typed in');
    const leaving = buildTripMapData({ transportations: [cruise([port(cozumel, '03')], { origin: typedIn })] });
    expect(leaving.unplaced).toEqual([
      expect.objectContaining({ name: 'Aurora', missing: 'origin', port: { name: 'Typed in', role: 'embarkation' } }),
    ]);
    const ending = buildTripMapData({ transportations: [cruise([port(cozumel, '03')], { destination: typedIn })] });
    expect(ending.unplaced).toEqual([
      expect.objectContaining({ name: 'Aurora', missing: 'destination', port: { name: 'Typed in', role: 'disembarkation' } }),
    ]);
  });

  it('lists both ends and the ports in the order of the cruise when none has coordinates', () => {
    const nowhere = aTransportation({
      type: 'cruise',
      origin: 'Old Port',
      destination: 'New Port',
      departureTime: '2026-06-01T16:00:00',
      arrivalTime: '2026-06-05T07:00:00',
      metadata: {
        origin: 'Old Port',
        destination: at('New Port'),
        ship: 'Aurora',
        portCalls: [port(at('Typed in'), '03')],
      },
    });
    const { unplaced, routes } = buildTripMapData({ transportations: [nowhere] });
    expect(unplaced.map((entry) => [entry.missing, entry.port])).toEqual([
      ['origin', { name: 'Old Port', role: 'embarkation' }],
      ['place', { name: 'Typed in', role: 'call' }],
      ['destination', { name: 'New Port', role: 'disembarkation' }],
    ]);
    expect(routes).toEqual([]);
  });

  it('still lists a journey that is not a cruise once, by its name', () => {
    const boat = aTransportation({ type: 'boat', metadata: { origin: at('Here'), destination: at('There') } });
    const { unplaced } = buildTripMapData({ transportations: [boat] });
    expect(unplaced).toEqual([expect.objectContaining({ name: 'Here → There', missing: 'place' })]);
    expect(unplaced[0].port).toBeUndefined();
  });
});
