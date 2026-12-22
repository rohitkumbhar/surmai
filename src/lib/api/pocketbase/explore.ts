import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

/** One thing to do, as the server trimmed it from OpenStreetMap. */
export type ExplorePlace = {
  /** The OpenStreetMap element, such as node/123 */
  id: string;
  name: string;
  category: string;
  /** The tag value that matched, such as museum */
  kind: string;
  latitude: number;
  longitude: number;
  address?: string;
  website?: string;
  phone?: string;
  openingHours?: string;
};

/** Around one of the trip's destinations, or around a point */
export type ExplorePoint = { latitude: number; longitude: number; radius: number };
export type ExploreArea = { destinationId: string; radius?: number } | ExplorePoint;

export type ExploreSearch = {
  area: ExploreArea;
  categories: string[];
  name?: string;
};

/**
 * Finds things to do around a trip destination or a point. The server builds
 * the Overpass query from these fields; nothing here is passed to Overpass as is.
 */
export const explorePlaces = async (tripId: string, search: ExploreSearch): Promise<ExplorePlace[]> => {
  const response = await pb.send<{ places: ExplorePlace[] }>(`/api/surmai/trip/${tripId}/explore-places`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...search.area, categories: search.categories, name: search.name || '' }),
  });
  return response.places || [];
};
