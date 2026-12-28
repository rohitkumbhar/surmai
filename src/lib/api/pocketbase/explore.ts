import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

/** One thing to do, as the server trimmed it from OpenStreetMap. */
export type ExplorePlace = {
  /** The OpenStreetMap element, such as node/123 */
  id: string;
  name: string;
  /** The English name, when it is another one */
  nameEn?: string;
  category: string;
  /** The tag value that matched, such as museum */
  kind: string;
  latitude: number;
  longitude: number;
  address?: string;
  website?: string;
  phone?: string;
  openingHours?: string;
  /** Grows with how well-known it is */
  fame?: number;
  /** In other languages, by their two letters, where nameEn or name is not what it is called there */
  names?: Record<string, string>;
  /** The rest is there where somebody noted it on OpenStreetMap */
  cuisine?: string[];
  /** Some of the food, or all of it */
  vegetarian?: 'yes' | 'only';
  vegan?: 'yes' | 'only';
  wheelchair?: 'yes' | 'limited' | 'no';
  /** Whether it costs something to get in, and how much */
  fee?: 'yes' | 'no' | 'donation';
  charge?: string;
};

/** Around one of the trip's destinations, or around a point */
export type ExplorePoint = { latitude: number; longitude: number; radius: number };
export type ExploreArea = { destinationId: string; radius?: number } | ExplorePoint;

export type ExploreSearch = {
  area: ExploreArea;
  categories: string[];
  /** Narrows the categories, such as to museums */
  kinds?: string[];
  name?: string;
};

export type ExploreResult = {
  places: ExplorePlace[];
  /** The server is still getting places for this area, so there is more to come */
  preparing?: boolean;
  /** Where the server gets them from does not answer; it keeps trying */
  failing?: boolean;
  /** The server's source has nothing on this part of the world */
  uncovered?: boolean;
};

/** Finds things to do around a trip destination or a point, among the places the server keeps. */
export const explorePlaces = async (tripId: string, search: ExploreSearch): Promise<ExploreResult> => {
  const response = await pb.send<ExploreResult>(`/api/surmai/trip/${tripId}/explore-places`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...search.area,
      categories: search.categories,
      kinds: search.kinds || [],
      name: search.name || '',
    }),
  });
  return { ...response, places: response.places || [] };
};

/** A hotel, station, sight or other place whose name fits what was typed */
export type PlaceSuggestion = {
  /** The OpenStreetMap element, such as node/123 */
  id: string;
  name: string;
  nameEn?: string;
  /** The tag value that says what it is, such as hotel */
  kind: string;
  latitude: number;
  longitude: number;
  address?: string;
  /** The trip's destination it is nearest to */
  destinationId: string;
};

/** What to suggest where not every place makes sense */
export type PlacesOnly = 'stays' | 'stations';

/** Suggests places by name near the trip's destinations, among those the server keeps. */
export const suggestPlaces = async (
  tripId: string,
  { only, ...search }: { text: string; destinationId?: string; only?: PlacesOnly }
): Promise<{ places: PlaceSuggestion[]; preparing?: boolean }> => {
  const response = await pb.send<{ places: PlaceSuggestion[]; preparing?: boolean }>(
    `/api/surmai/trip/${tripId}/search-places`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...search, ...(only && { [only]: true }) }),
    }
  );
  return { ...response, places: response.places || [] };
};

export type PlacesExplorerStatus = {
  squares: number;
  /** Squares of the map still to be fetched, or fetched again */
  waiting: number;
  places: number;
  bytes: number;
  updated?: string;
  areas?: string[];
  /** When a Gazetteer last said what it has */
  checked?: string;
  /** When places last arrived */
  fetched?: string;
  error?: string;
};

/** For administrators: how many places the server has, and whether its source answers */
export const getPlacesExplorerStatus = () =>
  pbAdmin.send<PlacesExplorerStatus>('/api/surmai/settings/places-explorer', { method: 'GET' });

/** For administrators: has all places fetched from the Gazetteer again */
export const refreshPlacesExplorer = () =>
  pbAdmin.send<PlacesExplorerStatus>('/api/surmai/settings/places-explorer/refresh', { method: 'POST' });
