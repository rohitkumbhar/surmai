import { locationAt } from '@src/components/places/placeAddress.ts';
import { cruiseOf } from '@src/lib/cruise.ts';
import { fromStored } from '@src/lib/localTime.ts';

import type { Activity, Lodging, Place, PortCall, Transportation } from '@src/types/trips.ts';

export type LatLng = [number, number];

export type TripMapEntryType = 'transportation' | 'lodging' | 'activity';

/** Where a pin sits for its entry: either end of a journey, or the entry's one place. */
export type TripMapRole = 'origin' | 'destination' | 'place';

export type TripMapEntry = {
  id: string;
  entryType: TripMapEntryType;
  /** The entry's own type, such as flight, hotel or activity */
  kind: string;
  name: string;
  startTime?: string;
  endTime?: string;
};

export type TripMapMarker = TripMapEntry & {
  key: string;
  role: TripMapRole;
  placeName?: string;
  position: LatLng;
};

export type TripMapRoute = TripMapEntry & {
  key: string;
  from: LatLng;
  to: LatLng;
};

/** Where a cruise is when it is at a port: starting, calling at one, or ending */
export type CruisePortRole = 'embarkation' | 'call' | 'disembarkation';

export type UnplacedEntry = TripMapEntry & {
  /** What has no coordinates: the whole entry, or one end of a journey */
  missing: TripMapRole;
  /** For a cruise, the port that has no coordinates, so the list can name it */
  port?: { name: string; role: CruisePortRole };
};

export type TripMapData = {
  markers: TripMapMarker[];
  routes: TripMapRoute[];
  unplaced: UnplacedEntry[];
};

/** Transportation types kept in one place rather than travelled between */
const SINGLE_PLACE_TRANSPORTATION = ['rental_car', 'parking'];

type Coordinates = { latitude?: unknown; longitude?: unknown };

/** Reads a latitude or longitude stored as a number or a string; undefined when it is not one. */
export const parseCoordinate = (value: unknown, limit: number): number | undefined => {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number) || Math.abs(number) > limit) {
    return undefined;
  }
  return number;
};

/**
 * The position of a stored place, airport or point. 0,0 is treated as missing:
 * it is what an empty form leaves behind, not where anyone stays.
 */
export const toLatLng = (place: unknown): LatLng | undefined => {
  if (!place || typeof place !== 'object') {
    return undefined;
  }
  const { latitude, longitude } = place as Coordinates;
  const lat = parseCoordinate(latitude, 90);
  const lng = parseCoordinate(longitude, 180);
  if (lat === undefined || lng === undefined || (lat === 0 && lng === 0)) {
    return undefined;
  }
  return [lat, lng];
};

const placeName = (place: unknown, fallback?: string): string | undefined => {
  if (place && typeof place === 'object' && typeof (place as Place).name === 'string') {
    return (place as Place).name;
  }
  return typeof place === 'string' && place ? place : fallback;
};

export const transportationName = (transportation: Transportation): string => {
  const metadata = transportation.metadata || {};
  if (transportation.type === 'rental_car') {
    return metadata.rentalCompany || placeName(metadata.place) || transportation.origin;
  }
  if (transportation.type === 'parking') {
    return metadata.provider || placeName(metadata.place) || transportation.origin;
  }
  const ship = cruiseOf(transportation)?.ship;
  if (ship) {
    return ship;
  }
  const origin = placeName(metadata.origin, transportation.origin) || '?';
  const destination = placeName(metadata.destination, transportation.destination) || '?';
  return `${origin} → ${destination}`;
};

/** Puts the ports of a cruise on the map, and gives where they are in the order the ship calls at them. */
const portsMapData = (entry: TripMapEntry, calls: PortCall[], data: TripMapData): LatLng[] =>
  calls.flatMap((call, index) => {
    const position = toLatLng(call.place);
    if (!position) {
      data.unplaced.push({
        ...entry,
        startTime: fromStored(call.arrival),
        missing: 'place',
        port: { name: call.place.name, role: 'call' },
      });
      return [];
    }
    data.markers.push({
      ...entry,
      key: `${entry.id}-port-${index}`,
      role: 'place',
      position,
      placeName: call.place.name,
      startTime: fromStored(call.arrival),
      endTime: fromStored(call.allAboard),
    });
    return [position];
  });

/** A line from each point to the next. */
const addLegs = (entry: TripMapEntry, points: LatLng[], data: TripMapData) => {
  points.slice(1).forEach((to, index) => {
    data.routes.push({ ...entry, key: `${entry.id}-leg-${index}`, from: points[index], to });
  });
};

const transportationMapData = (transportation: Transportation, data: TripMapData) => {
  const metadata = transportation.metadata || {};
  const cruise = cruiseOf(transportation);
  const entry: TripMapEntry = {
    id: transportation.id,
    entryType: 'transportation',
    kind: transportation.type,
    name: transportationName(transportation),
    startTime: transportation.departureTime,
    endTime: transportation.arrivalTime,
  };

  if (SINGLE_PLACE_TRANSPORTATION.includes(transportation.type)) {
    const position = toLatLng(metadata.place);
    if (position) {
      data.markers.push({ ...entry, key: `${entry.id}-place`, role: 'place', position, placeName: placeName(metadata.place) });
    } else {
      data.unplaced.push({ ...entry, missing: 'place' });
    }
    return;
  }

  // The station that was picked for an address, or else the city
  const origin = locationAt(metadata.originAddress, metadata.originLocation) || metadata.origin;
  const destination = locationAt(metadata.destinationAddress, metadata.destinationLocation) || metadata.destination;
  const from = toLatLng(origin);
  const to = toLatLng(destination);
  const ports = cruise ? portsMapData(entry, cruise.portCalls, data) : [];
  // A cruise names the port at each end it cannot show; any other journey is listed once by its name
  const unplacedOrigin: UnplacedEntry = cruise
    ? { ...entry, missing: 'origin', port: { name: placeName(origin, transportation.origin) || '?', role: 'embarkation' } }
    : { ...entry, missing: 'origin' };
  const unplacedDestination: UnplacedEntry = cruise
    ? {
        ...entry,
        startTime: transportation.arrivalTime,
        missing: 'destination',
        port: { name: placeName(destination, transportation.destination) || '?', role: 'disembarkation' },
      }
    : { ...entry, missing: 'destination' };
  if (!from && !to) {
    if (cruise) {
      data.unplaced.push(unplacedOrigin, unplacedDestination);
    } else {
      data.unplaced.push({ ...entry, missing: 'place' });
    }
    addLegs(entry, ports, data);
    return;
  }
  if (from) {
    data.markers.push({
      ...entry,
      key: `${entry.id}-origin`,
      role: 'origin',
      position: from,
      placeName: placeName(origin, transportation.origin),
    });
  } else {
    data.unplaced.push(unplacedOrigin);
  }
  if (to) {
    data.markers.push({
      ...entry,
      key: `${entry.id}-destination`,
      role: 'destination',
      position: to,
      placeName: placeName(destination, transportation.destination),
    });
  } else {
    data.unplaced.push(unplacedDestination);
  }
  if (ports.length > 0) {
    addLegs(entry, [from, ...ports, to].filter((point): point is LatLng => !!point), data);
  } else if (from && to) {
    data.routes.push({ ...entry, key: `${entry.id}-route`, from, to });
  }
};

/** The place picked for the address of an entry, or else its destination */
const whereabouts = (entry: Lodging | Activity): unknown =>
  locationAt(entry.address, entry.metadata?.location) || entry.metadata?.place;

const singlePlaceMapData = (entry: TripMapEntry, place: unknown, data: TripMapData) => {
  const position = toLatLng(place);
  if (position) {
    data.markers.push({ ...entry, key: `${entry.id}-place`, role: 'place', position, placeName: placeName(place) });
  } else {
    data.unplaced.push({ ...entry, missing: 'place' });
  }
};

const byStartTime = (a: TripMapEntry, b: TripMapEntry) => (a.startTime || '').localeCompare(b.startTime || '');

/** Everything a trip map shows: the pins, the lines between journey ends, and what has no coordinates. */
export const buildTripMapData = ({
  transportations = [],
  lodgings = [],
  activities = [],
}: {
  transportations?: Transportation[];
  lodgings?: Lodging[];
  activities?: Activity[];
}): TripMapData => {
  const data: TripMapData = { markers: [], routes: [], unplaced: [] };

  [...transportations].sort((a, b) => (a.departureTime || '').localeCompare(b.departureTime || '')).forEach((t) => {
    transportationMapData(t, data);
  });

  [...lodgings].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')).forEach((lodging) => {
    singlePlaceMapData(
      {
        id: lodging.id,
        entryType: 'lodging',
        kind: lodging.type,
        name: lodging.name,
        startTime: lodging.startDate,
        endTime: lodging.endDate,
      },
      whereabouts(lodging),
      data
    );
  });

  [...activities].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')).forEach((activity) => {
    singlePlaceMapData(
      {
        id: activity.id,
        entryType: 'activity',
        kind: 'activity',
        name: activity.name,
        startTime: activity.startDate,
        endTime: activity.endDate,
      },
      whereabouts(activity),
      data
    );
  });

  data.unplaced.sort(byStartTime);
  return data;
};

/** The south-west and north-east corners around the points, or undefined when there are none. */
export const boundsOf = (points: LatLng[]): [LatLng, LatLng] | undefined => {
  if (points.length === 0) {
    return undefined;
  }
  let [south, west] = points[0];
  let [north, east] = points[0];
  for (const [lat, lng] of points) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
    west = Math.min(west, lng);
    east = Math.max(east, lng);
  }
  return [
    [south, west],
    [north, east],
  ];
};

/** The positions of the trip's destinations, used to frame a map that has no entries on it yet. */
export const destinationPositions = (destinations: Place[] | undefined): LatLng[] =>
  (destinations || []).map(toLatLng).filter((p): p is LatLng => !!p);

/** The link that opens an entry in the trip's Organization tab. */
export const entryLink = (tripId: string, entry: Pick<TripMapEntry, 'id' | 'entryType'>): string => {
  const section = entry.entryType === 'activity' ? 'activities' : entry.entryType;
  return `/trips/${tripId}?section=${section}&entry=${encodeURIComponent(entry.id)}#organization`;
};
