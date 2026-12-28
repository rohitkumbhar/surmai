import { ClientResponseError } from 'pocketbase';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readWithFallback } from '@src/lib/offline/readWithFallback.ts';
import { getSavedTrips } from '@src/lib/offline/savedData.ts';
import { mergePassports } from '@src/lib/passports.ts';

import type {
  NewTravellerProfile,
  TravellerProfile,
  TravellerProfileManager,
  TravellerShares,
} from '@src/types/trips.ts';

const collection = pb.collection('traveller_profiles');

// List endpoints return managers as IDs with an expand sidecar.
// Normalise each profile so that managers always contains enriched objects.
const normalizeManagers = (p: any): TravellerProfile => {
  if (Array.isArray(p.expand?.managers)) {
    p.managers = p.expand.managers as TravellerProfileManager[];
  } else {
    p.managers = [];
  }
  return p as TravellerProfile;
};

export const createTravellerProfile = async (data: Partial<NewTravellerProfile>) => {
  return (await collection.create(data)) as TravellerProfile;
};

export const getTravellerProfile = (id: string): Promise<TravellerProfile> => {
  // The OnRecordViewRequest hook enriches managers in-place; no expand needed.
  return collection.getOne<TravellerProfile>(id);
};

export const getMyTravellerProfile = async (email: string): Promise<TravellerProfile | null> => {
  try {
    const raw = await collection.getFirstListItem<any>(`email = "${email}"`, { expand: 'managers' });
    return normalizeManagers(raw);
  } catch {
    return null;
  }
};

export const upsertMyTravellerProfile = async (
  email: string,
  ownerId: string,
  data: Partial<NewTravellerProfile>,
  files: File[],
  before?: TravellerProfile
): Promise<TravellerProfile> => {
  let existing: TravellerProfile | null = null;
  try {
    existing = await collection.getFirstListItem<TravellerProfile>(`email = "${email}"`);
  } catch {
    // not found
  }

  let profile: TravellerProfile;
  if (existing) {
    await updateTravellerProfile(existing.id, data, before);
    profile = await collection.getOne<TravellerProfile>(existing.id);
  } else {
    profile = (await collection.create({ ...data, email, ownerId })) as TravellerProfile;
  }

  if (files.length > 0) {
    const formData = new FormData();
    files.forEach((file) => formData.append('attachments', file));
    await collection.update(profile.id, formData);
    profile = await collection.getOne<TravellerProfile>(profile.id);
  }

  return profile;
};

// Every traveller on a saved trip, once
const savedTravellers = async () => {
  const trips = await getSavedTrips();
  if (trips.length === 0) return undefined;
  const travellers = trips.flatMap((saved) => saved.travellers);
  return [...new Map(travellers.map((p) => [p.id, p])).values()];
};

export const listTravellerProfiles = async (): Promise<TravellerProfile[]> => {
  return readWithFallback(async () => {
    const raw = await collection.getFullList<any>({ sort: '-created', expand: 'managers' });
    return raw.map(normalizeManagers);
  }, savedTravellers);
};

export const fetchTripTravellerProfiles = async (travellerIds: string[]): Promise<TravellerProfile[]> => {
  if (travellerIds.length === 0) return [];
  const filter = travellerIds.map((id) => `id = "${id}"`).join(' || ');
  const raw = await collection.getFullList<any>({ filter, expand: 'managers' });
  return raw.map(normalizeManagers);
};

export const listTripTravellerProfiles = async (travellerIds: string[]): Promise<TravellerProfile[]> => {
  return readWithFallback(
    () => fetchTripTravellerProfiles(travellerIds),
    async () => (await savedTravellers())?.filter((profile) => travellerIds.includes(profile.id))
  );
};

/**
 * The query for the profiles of a trip's travelers. They are part of the key,
 * so that assigning a traveler loads the profiles again instead of keeping the
 * ones of the travelers the trip had when it was opened.
 */
export const tripTravellersQuery = (tripId: string | undefined, travellerIds: string[] = []) => ({
  queryKey: ['listTripTravellerProfiles', tripId, travellerIds],
  queryFn: () => listTripTravellerProfiles(travellerIds),
});

/**
 * Saves changes to a profile. The passports are one list, so with `before`,
 * the profile as it was opened, only what was changed in them is saved.
 */
export const updateTravellerProfile = async (
  id: string,
  data: Partial<TravellerProfile>,
  before?: TravellerProfile
) => {
  if (!data.passports || !before) return collection.update(id, data);
  const current = await collection.getOne<TravellerProfile>(id);
  const passports = mergePassports(before.passports, data.passports, current.passports);
  return collection.update(id, { ...data, passports });
};

/** Only the owner of the profile may do this. */
export const removeTravellerManager = (id: string, managerId: string) => {
  return collection.update(id, { 'managers-': managerId });
};

/** Refused while the traveler has a share in an expense: see sharesInTheWay. */
export const deleteTravellerProfile = (id: string) => {
  return collection.delete(id);
};

/**
 * The expenses that kept a profile from being deleted, if that is what went
 * wrong. Only those the user can see are named; the others are counted.
 */
export const sharesInTheWay = (error: unknown): TravellerShares | undefined => {
  const shares = error instanceof ClientResponseError ? error.response.data?.shares : undefined;
  if (shares?.code !== 'traveller_has_shares') return undefined;
  return { expenses: shares.params?.expenses || [], hidden: shares.params?.hidden || 0 };
};

export const uploadTravellerAttachments = (id: string, files: File[]) => {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('attachments', file);
  });
  return collection.update(id, formData);
};
