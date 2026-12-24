import { toStoredDay } from '@src/lib/localTime.ts';

import type { ExplorePlace, ExplorePoint } from '@src/lib/api';
import type { Place, Trip } from '@src/types/trips.ts';

/** The categories the server knows. Keep in step with backend/explore. */
export const CATEGORY_KEYS = ['attractions', 'culture', 'outdoors', 'food_drink'] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

/** The server refuses circles outside these, in meters. */
export const MIN_RADIUS = 100;
export const MAX_RADIUS = 50000;
/** Around a destination: most of what a large city is known for */
export const DEFAULT_RADIUS = 5000;

const EARTH_RADIUS = 6371008.8;

/** The distance between two points in meters, along the earth's surface. */
export const distanceInMeters = (from: [number, number], to: [number, number]): number => {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to[0] - from[0]);
  const dLng = toRadians(to[1] - from[1]);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(from[0])) * Math.cos(toRadians(to[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
};

/**
 * The circle to search for what the map shows: centered on the map, reaching
 * its corner, within the radius the server allows. Coordinates are rounded the
 * way the server rounds them, so panning a little reuses the cached search.
 */
export const areaForView = (center: [number, number], corner: [number, number]): ExplorePoint => {
  const radius = Math.round(distanceInMeters(center, corner) / 100) * 100;
  return {
    latitude: Math.round(center[0] * 1e4) / 1e4,
    longitude: Math.round((((((center[1] + 180) % 360) + 360) % 360) - 180) * 1e4) / 1e4,
    radius: Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, radius)),
  };
};

/** The trip destinations the explorer can search around: the ones with coordinates. */
export const explorableDestinations = (trip: Trip): Place[] =>
  (trip.destinations || []).filter((destination) => {
    const lat = Number(destination.latitude);
    const lng = Number(destination.longitude);
    return (
      destination.latitude !== undefined &&
      destination.longitude !== undefined &&
      destination.latitude !== '' &&
      destination.longitude !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      !(lat === 0 && lng === 0)
    );
  });

/** "theme_park" → "Theme park" */
export const humanizeKind = (kind: string): string => {
  const words = kind.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
};

/**
 * The activity saved for a place: a draft on a day of the trip, with the
 * place's position so it shows on the trip map, to be filled in later.
 */
export const activityFromPlace = (place: ExplorePlace, day: string, fallbackAddress: string) => ({
  name: place.name,
  description: humanizeKind(place.kind),
  address: place.address || fallbackAddress,
  startDate: toStoredDay(day)!,
  endDate: toStoredDay(day)!,
  link: place.website || '',
  metadata: {
    isDraft: true,
    source: 'explorer',
    osmId: place.id,
    category: place.category,
    place: {
      id: place.id,
      name: place.name,
      latitude: String(place.latitude),
      longitude: String(place.longitude),
    },
  },
});
