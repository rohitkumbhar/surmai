import type { PlaceSuggestion } from '@src/lib/api';
import type { EntryLocation } from '@src/types/trips.ts';

/**
 * What to write in an address field for a place that was picked there. Many
 * places only have a city or nothing at all on the map, and then their name is
 * what a maps app finds them by.
 */
export const addressFor = (place: PlaceSuggestion, destinationName?: string, withName = false): string => {
  const address = place.address || '';
  const hasStreet = address.includes(',') || /\d/.test(address);
  const hasCity = address.includes(',') || (!!address && !hasStreet);
  return [withName || !hasStreet ? place.name : '', address, hasCity ? '' : destinationName || '']
    .filter((part) => part)
    .join(', ');
};

/** Where a picked place is, to keep with the address it was picked for. */
export const locationOf = (place: PlaceSuggestion, address: string): EntryLocation => ({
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
