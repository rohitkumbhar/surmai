import { distanceInMeters, explorableDestinations } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { toLatLng } from '@src/components/trip/map/tripMapData.ts';

import type { LatLng, TripMapEntry, TripMapMarker } from '@src/components/trip/map/tripMapData.ts';
import type { Place, Trip } from '@src/types/trips.ts';

/** How far from a destination something still belongs to it, in meters */
const NEAR = 50_000;
/** Airports can be further out than anything people do in a city */
const NEAR_AIRPORT = 80_000;

/** A destination of the trip, with what is planned around it. */
export type TripStop = {
  /** Its place in the trip's destinations, from 1. Also its name in links. */
  number: number;
  destination: Place;
  /** Missing when the destination has no coordinates */
  position?: LatLng;
  /** Stays, activities, rental cars and parking there, in order of time */
  entries: TripMapMarker[];
  /** From the first check-in there to the last check-out */
  stay?: { from: string; to: string };
  /** Cruises that set sail from there. Their ports of call there are among the entries. */
  departures: TripMapMarker[];
};

/** A line of the trip's route: getting somewhere, or being there. */
export type RouteItem = { type: 'journey'; journey: TripMapEntry } | { type: 'stop'; stop: TripStop };

const distanceTo = (stop: TripStop, position: LatLng) =>
  stop.position ? distanceInMeters(stop.position, position) : Infinity;

/**
 * The trip's destinations and what is planned at each. Something near two of
 * them belongs to the nearer one, and a city that is visited twice has the same
 * plans both times.
 */
export const buildTripStops = (destinations: Place[] | undefined, markers: TripMapMarker[]): TripStop[] => {
  const stops: TripStop[] = (destinations || []).map((destination, index) => ({
    number: index + 1,
    destination,
    position: toLatLng(destination),
    entries: [],
    departures: [],
  }));

  /** Puts a pin with the stops it is nearest to, if it is near any */
  const atNearest = (marker: TripMapMarker, list: (stop: TripStop) => TripMapMarker[]) => {
    const nearest = Math.min(...stops.map((stop) => distanceTo(stop, marker.position)));
    if (nearest <= NEAR) {
      stops.filter((stop) => distanceTo(stop, marker.position) === nearest).forEach((stop) => list(stop).push(marker));
    }
  };
  markers.filter((m) => m.role === 'place').forEach((marker) => atNearest(marker, (stop) => stop.entries));
  markers
    .filter((m) => m.role === 'origin' && m.kind === 'cruise')
    .forEach((marker) => atNearest(marker, (stop) => stop.departures));

  for (const stop of stops) {
    stop.entries.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
    stop.departures.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
    const stays = stop.entries.filter((entry) => entry.entryType === 'lodging' && entry.startTime);
    if (stays.length > 0) {
      stop.stay = {
        from: stays[0].startTime!,
        to: stays.map((entry) => entry.endTime || entry.startTime!).reduce((last, end) => (end > last ? end : last)),
      };
    }
  }
  return stops;
};

/** Whether a pin lies at one of the stops, whose own pin stands for it while the map shows the whole trip. */
export const isAtStop = (stops: TripStop[], marker: TripMapMarker): boolean =>
  stops.some((stop) => distanceTo(stop, marker.position) <= (marker.role === 'place' ? NEAR : NEAR_AIRPORT));

/**
 * When there is first something planned at each stop, as far as that agrees
 * with their order. A city that is visited twice has the same plans both times,
 * so the second visit needs something after the stop before it.
 */
const reachedAt = (stops: TripStop[]): (string | undefined)[] => {
  let since = '';
  return stops.map(({ entries }) => {
    const reached = entries.find((entry) => entry.startTime && entry.startTime > since)?.startTime;
    since = reached || since;
    return reached;
  });
};

/**
 * The journeys and destinations in the order they are traveled. Destinations
 * keep the order they have in the trip, and the journey that arrives at one goes
 * before it. Where nothing arrives, as on a road trip, what is planned there says
 * whether a journey comes later.
 */
export const buildRoute = (stops: TripStop[], markers: TripMapMarker[]): RouteItem[] => {
  const journeys = new Map<string, { entry: TripMapEntry; from?: LatLng; to?: LatLng }>();
  for (const marker of markers.filter((m) => m.role !== 'place')) {
    const journey = journeys.get(marker.id) || { entry: marker };
    journey[marker.role === 'origin' ? 'from' : 'to'] = marker.position;
    journeys.set(marker.id, journey);
  }

  const route: RouteItem[] = [];
  let next = 0;
  const goOnTo = (index: number) => {
    for (; next < index; next++) {
      route.push({ type: 'stop', stop: stops[next] });
    }
  };
  const isNear = (stop: TripStop, position?: LatLng) => !!position && distanceTo(stop, position) <= NEAR_AIRPORT;
  const isAtAny = (position?: LatLng) => stops.some((stop) => isNear(stop, position));
  const reached = reachedAt(stops);

  const inOrder = [...journeys.values()].sort((a, b) =>
    (a.entry.startTime || '').localeCompare(b.entry.startTime || '')
  );
  inOrder.forEach(({ entry, from, to }, position) => {
    const isLater = (index: number) => !!reached[index] && reached[index] >= (entry.startTime || '');
    // A ride within a city does not arrive there
    const arrivesAt = stops.findIndex((stop, index) => index >= next && isNear(stop, to) && !isNear(stop, from));
    // An airport can be nearer to a later stop than to the one people go to first
    const firstLater = stops.findIndex((_, index) => index >= next && index < arrivesAt && isLater(index));
    if (arrivesAt >= 0) {
      goOnTo(firstLater >= 0 ? firstLater : arrivesAt);
    } else {
      const later = inOrder.slice(position + 1);
      const leaves = !!from && !!to && isAtAny(from) && !isAtAny(to);
      const isWayHome = leaves && !later.some((journey) => isAtAny(journey.from) || isAtAny(journey.to));
      // The stops that were reached some other way before this journey
      let visited = next;
      for (let index = next; index < stops.length; index++) {
        const stop = stops[index];
        if (isLater(index) || later.some((journey) => isNear(stop, journey.to))) {
          break;
        }
        // Nothing is planned at some, and those at the other end come after it
        if (reached[index] || (isWayHome && distanceTo(stop, from) <= distanceTo(stop, to))) {
          visited = index + 1;
        }
      }
      goOnTo(visited);
      if (stops[next] && isNear(stops[next], from)) {
        // It leaves from a destination nothing was booked to get to
        goOnTo(next + 1);
      }
    }
    route.push({ type: 'journey', journey: entry });
    if (arrivesAt >= 0 && firstLater < 0) {
      goOnTo(arrivesAt + 1);
    }
  });
  goOnTo(stops.length);
  return route;
};

/** The link that opens the trip's map where there are things to do to be found. */
export const exploreLink = (trip: Trip): string => {
  const [first] = explorableDestinations(trip);
  return `/trips/${trip.id}${first ? `?stop=${trip.destinations!.indexOf(first) + 1}` : ''}#map`;
};

/** The points of a flight's line, bent a little so that there and back do not cover each other. */
export const bend = (from: LatLng, to: LatLng): LatLng[] => {
  const steps = 32;
  const [lat, lng] = [to[0] - from[0], to[1] - from[1]];
  return Array.from({ length: steps + 1 }, (_, step) => {
    const along = step / steps;
    const aside = 0.5 * along * (1 - along);
    return [Math.max(-85, Math.min(85, from[0] + lat * along + lng * aside)), from[1] + lng * along - lat * aside];
  });
};
