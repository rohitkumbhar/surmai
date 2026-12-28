import type { PlaceSuggestion } from '@src/lib/api';
import type { EntryLocation } from '@src/types/trips.ts';

/**
 * What to write in an address field for a place that was picked there. The map
 * has no street for many of them, which leaves the city. The name of the place
 * is no address, so it is never written instead: see whereToFind.
 */
export const addressFor = (place: Pick<PlaceSuggestion, 'address'>, destinationName?: string): string => {
  const address = place.address || '';
  const hasCity = address.includes(',') || (!!address && !/\d/.test(address));
  return [address, hasCity ? '' : destinationName || ''].filter((part) => part).join(', ');
};

/**
 * The same for a station. A journey shows nothing but the address, and nobody
 * looks for a train by the street, so this does begin with the name.
 */
export const stationAddressFor = (
  station: Pick<PlaceSuggestion, 'name' | 'address'>,
  destinationName?: string
): string => {
  const address = addressFor(station, destinationName);
  return address && !station.name.includes(address) ? `${station.name}, ${address}` : station.name;
};

/** Where a picked place is, to keep with the address it was picked for. */
export const locationOf = (
  place: Pick<PlaceSuggestion, 'id' | 'name' | 'latitude' | 'longitude'>,
  address: string
): EntryLocation => ({
  id: place.id,
  name: place.name,
  latitude: place.latitude,
  longitude: place.longitude,
  address,
});

/**
 * The location, as long as it still belongs to the address. It does not once
 * the address was changed, here or by anything else that knows nothing of it.
 */
export const locationAt = (address: string | undefined, location: unknown): EntryLocation | undefined => {
  if (!location || typeof location !== 'object') {
    return undefined;
  }
  const known = location as EntryLocation;
  return known.address && known.address.trim() === (address || '').trim() ? known : undefined;
};

/**
 * What to look an entry up by in a maps app, and to show as where it is. Both
 * have the name of the place that was picked for it, which the address does
 * not: without a street that is all there is to find it by. The name is not
 * shown where it is the one of the entry.
 */
export const whereToFind = (entry: {
  name?: string;
  address?: string;
  metadata?: { location?: unknown };
}): { query: string; label: string } => {
  const address = entry.address || '';
  const place = locationAt(address, entry.metadata?.location)?.name;
  const query = place && !address.includes(place) ? `${place}, ${address}` : address;
  return { query, label: place === entry.name ? address : query };
};
