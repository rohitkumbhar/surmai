import { toLatLng } from '@src/components/trip/map/tripMapData.ts';
import { placeToKeep } from '@src/lib/cruise.ts';
import { plain } from '@src/lib/placeNames.ts';

import type { Place } from '@src/types/trips.ts';

/*
  Adding the ports of a cruise to the destinations of its trip. The destinations people already have stay as they
  are, in their order: the ports only add to them, and fill in where one of them is missing its location.
*/

/**
 * Whether a port is that destination: the same place, or one with the same name, capitals and accents aside. Two
 * places in different countries are not the same, even by name; one without a country can be either.
 */
/** A name with capitals, accents and spaces around it aside */
const fold = (text?: string) => plain(text || '').trim();

export const isSameDestination = (a: Place, b: Place): boolean => {
  if (a.id && a.id === b.id) {
    return true;
  }
  if (!fold(a.name) || fold(a.name) !== fold(b.name)) {
    return false;
  }
  return !(fold(a.countryName) && fold(b.countryName) && fold(a.countryName) !== fold(b.countryName));
};

/**
 * The ports of a cruise in the order it sails: where it starts, the ports it calls at, and where it ends, each once.
 * The home port of a round trip is the first. Ports kept as text by older versions, with no place, are left out.
 */
export const cruisePorts = (ports: (Place | string | undefined)[]): Place[] =>
  ports.reduce<Place[]>((all, port) => {
    if (port && typeof port === 'object' && port.name && !all.some((known) => isSameDestination(known, port))) {
      all.push(placeToKeep(port) as Place);
    }
    return all;
  }, []);

/**
 * A destination that has no location, given the one of its port, and the state and country where it has none. Its
 * own name and id stay. Undefined when there is nothing to fill in.
 */
const located = (destination: Place, port: Place): Place | undefined => {
  if (toLatLng(destination) || !toLatLng(port)) {
    return undefined;
  }
  return {
    ...destination,
    latitude: port.latitude,
    longitude: port.longitude,
    stateName: destination.stateName || port.stateName,
    countryName: destination.countryName || port.countryName,
  };
};

/**
 * The destinations of a trip with the ports of a cruise, given in sailing order. A port that is a destination already
 * stays where it is, and fills in its location if that is missing. A new port goes after the port before it, or, if
 * none of those is a destination, before the next port that is; with none at all, at the end. Nothing is removed or
 * moved. changed says whether there is anything to save.
 */
export const withCruisePorts = (
  destinations: Place[] | undefined,
  ports: Place[]
): { destinations: Place[]; changed: boolean } => {
  const all = [...(destinations || [])];
  let changed = false;
  /** Where the last port placed is, so the next new one goes after it; -1 until one is */
  let after = -1;
  /** New ports that come before any port that is a destination */
  let waiting: Place[] = [];

  for (const port of ports) {
    let index = all.findIndex((destination) => isSameDestination(destination, port));
    if (index >= 0) {
      const filled = located(all[index], port);
      if (filled) {
        all[index] = filled;
        changed = true;
      }
      if (waiting.length > 0) {
        all.splice(index, 0, ...waiting);
        index += waiting.length;
        waiting = [];
        changed = true;
      }
      after = index;
    } else if (after >= 0) {
      all.splice(after + 1, 0, port);
      after += 1;
      changed = true;
    } else {
      waiting.push(port);
    }
  }
  if (waiting.length > 0) {
    all.push(...waiting);
    changed = true;
  }
  return { destinations: all, changed };
};
