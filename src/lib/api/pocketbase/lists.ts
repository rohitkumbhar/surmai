import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readWithFallback } from '@src/lib/offline/readWithFallback.ts';
import { getSavedTrips } from '@src/lib/offline/savedData.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { Place } from '@src/types/trips.ts';
import type { ListResult, RecordModel } from 'pocketbase';

export const loadDataset = (name: string) => {
  return pbAdmin.send('/api/surmai/settings/datasets', {
    method: 'POST',
    body: { name },
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
};

export const loadCities = () => {
  return loadDataset('places');
};

export const loadAirports = () => {
  return loadDataset('airports');
};

export const loadAirlines = () => {
  return loadDataset('airlines');
};

export const countPlaces = async () => {
  const { totalItems } = await pb.collection('places').getList(1, 1);
  return totalItems;
};

export const countAirports = async () => {
  const { totalItems } = await pb.collection('airports').getList(1, 1);
  return totalItems;
};

export const countAirlines = async () => {
  const { totalItems } = await pb.collection('airlines').getList(1, 1);
  return totalItems;
};

type Named = { id?: string; name?: string; iataCode?: string; code?: string };

/**
 * Offline, a search can only offer what the saved trips already use, such as
 * the airports of their flights.
 */
const searchSaved = async (query: string, pick: (saved: SavedTrip) => unknown[]) => {
  const needle = query.toLowerCase();
  const found = new Map<string, Named>();
  for (const saved of await getSavedTrips()) {
    for (const item of pick(saved) as Named[]) {
      if (!item || typeof item !== 'object' || !item.id || !item.name) continue;
      const text = [item.name, item.iataCode, item.code].filter(Boolean).join(' ').toLowerCase();
      if (text.includes(needle)) found.set(item.id, item);
    }
  }
  const items = [...found.values()];
  return {
    page: 1,
    perPage: items.length,
    totalItems: items.length,
    totalPages: 1,
    items,
  } as unknown as ListResult<RecordModel>;
};

/** Cities and towns by any of their names, the best match first, a page at a time. */
export const searchPlaces = (query: string, page: number = 1): Promise<{ items: Place[]; more: boolean }> => {
  return readWithFallback(
    () => pb.send('/api/surmai/places', { query: { query, page }, requestKey: null }),
    async () => {
      const { items } = await searchSaved(query, (saved) => [
        ...(saved.trip.destinations || []),
        ...[...saved.lodgings, ...saved.activities, ...saved.transportations].map((entry) => entry.metadata?.place),
      ]);
      return { items: items as unknown as Place[], more: false };
    }
  );
};

const searchAirportsOnline = async (query: string) => {
  const result = await pb.collection('airports').getList(1, 10, {
    filter: `iataCode="${query.toUpperCase()}"`,
  });
  if (result.items.length === 1) {
    return result;
  }

  return await pb.collection('airports').getList(1, 10, {
    filter: `name~"${query}"`,
  });
};

export const searchAirports = (query: string) => {
  return readWithFallback(
    () => searchAirportsOnline(query),
    () =>
      searchSaved(query, (saved) =>
        saved.transportations.flatMap((entry) => [entry.metadata?.origin, entry.metadata?.destination])
      )
  );
};

export const searchAirlines = (query: string) => {
  return readWithFallback(
    () =>
      pb.collection('airlines').getList(1, 10, {
        filter: `name~"${query}"`,
      }),
    () => searchSaved(query, (saved) => saved.transportations.map((entry) => entry.metadata?.provider))
  );
};
