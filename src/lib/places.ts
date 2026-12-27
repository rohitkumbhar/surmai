import type { User } from '@src/types/auth.ts';
import type { Place } from '@src/types/trips.ts';

export const getMapsUrl = (user: User | undefined, destination: Place): string => {
  if (user?.mapsProvider === 'google') {
    return `https://www.google.com/maps/place/${destination.name},${destination.stateName ? `+${destination.stateName},` : ''},${destination.countryName ? `+${destination.countryName}` : ''}`;
  }
  return `https://www.openstreetmap.org/search?query=${destination.name},${destination.stateName || ''},${destination.countryName}`;
};

export const getMapsLink = (user: User | undefined, address: string): string => {
  if (user?.mapsProvider === 'google') {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`;
};

/**
 * A route from one place to another in the person's maps provider, for car
 * and bike entries. Only opened when they follow it.
 */
export const getDirectionsLink = (
  user: User | undefined,
  from: string | undefined,
  to: string | undefined,
  mode: 'car' | 'bike' = 'car'
): string | undefined => {
  if (!from || !to) {
    return undefined;
  }
  if (user?.mapsProvider === 'google') {
    const query = new URLSearchParams({
      api: '1',
      origin: from,
      destination: to,
      travelmode: mode === 'bike' ? 'bicycling' : 'driving',
    });
    return `https://www.google.com/maps/dir/?${query.toString()}`;
  }
  const query = new URLSearchParams({
    engine: mode === 'bike' ? 'fossgis_osrm_bike' : 'fossgis_osrm_car',
    from,
    to,
  });
  return `https://www.openstreetmap.org/directions?${query.toString()}`;
};
