import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';

/*
  The time zones of a booking. The server works them out and keeps them in the
  booking's own fields (see docs/time-zones.md). A booking saved on this device
  while offline has none yet, so the zone of the place it was saved with is
  the fallback. Everything that needs a booking's zone reads it here.
*/

const zoneOf = (place: unknown): string | undefined => {
  const zone = place && typeof place === 'object' ? (place as { timezone?: unknown }).timezone : undefined;
  return typeof zone === 'string' && zone !== '' ? zone : undefined;
};

export const departureZone = (entry: Pick<Transportation, 'departureTimezone' | 'metadata'>) =>
  entry.departureTimezone || zoneOf(entry.metadata?.origin) || zoneOf(entry.metadata?.place);

export const arrivalZone = (entry: Pick<Transportation, 'arrivalTimezone' | 'metadata'>) =>
  entry.arrivalTimezone || zoneOf(entry.metadata?.destination) || zoneOf(entry.metadata?.place);

export const stayZone = (entry: Pick<Lodging | Activity, 'timezone' | 'metadata'>) =>
  entry.timezone || zoneOf(entry.metadata?.place);

const ZONE_FIELDS = ['departureTimezone', 'arrivalTimezone', 'timezone'];
const PLACE_FIELDS = ['origin', 'destination', 'address'];
const PLACE_METADATA = ['origin', 'destination', 'place', 'originAddress', 'destinationAddress'];

type Values = Record<string, unknown>;

/**
 * The zone fields to clear on this device's copy of a booking when a change
 * that has not reached the server moves it somewhere else: the zones the
 * server worked out belong to the old place.
 */
export const outdatedZones = (before: Values, change: Values): Values => {
  const metadata = (values: Values) => (values.metadata || {}) as Values;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  const moved =
    PLACE_FIELDS.some((field) => field in change && !same(before[field], change[field])) ||
    ('metadata' in change &&
      PLACE_METADATA.some((field) => !same(metadata(before)[field], metadata(change)[field])));
  if (!moved) return {};
  return Object.fromEntries(
    ZONE_FIELDS.filter((field) => before[field] && !(field in change)).map((field) => [field, undefined])
  );
};
