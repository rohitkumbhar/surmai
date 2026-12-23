import type { TravellerProfile, Trip } from '@src/types/trips.ts';

/** A link that opens a form on the trip, already filled in (see useAddFromLink). */
export const addLink = (trip: Trip, add: string, params: Record<string, string | undefined> = {}) => {
  const query = new URLSearchParams({ add });
  Object.entries(params).forEach(([key, value]) => value && query.set(key, value));
  return `/trips/${trip.id}?${query.toString()}#organization`;
};

/** A link to one entry on the Organization tab, which scrolls to it. */
export const entryLink = (trip: Trip, entryId: string) =>
  `/trips/${trip.id}?entry=${encodeURIComponent(entryId)}#organization`;

/** A link to the trip's lists and notes. */
export const listsLink = (trip: Trip) => `/trips/${trip.id}#notes`;

/** Your own traveler profile, on the Travel Info tab of your profile. */
export const myTravelInfoLink = '/profile#travel_info';

/** Where to update a traveler's profile: your own on your profile, anyone else's on Traveler Profiles. */
export const travellerLink = (traveller: Pick<TravellerProfile, 'email'>, userEmail?: string) =>
  userEmail && traveller.email?.toLowerCase() === userEmail.toLowerCase() ? myTravelInfoLink : '/travellers';
