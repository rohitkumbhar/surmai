/**
 * What is saved on this device for the signed-in user. Records are kept as the
 * server sent them, so that dates are converted when they are read, in whatever
 * time zone the device is in by then.
 */
import { useEffect, useState } from 'react';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { storeDelete, storeGet, storeKeys, storeSet } from '@src/lib/offline/store.ts';

import type { User } from '@src/types/auth.ts';
import type { ExpenseSummary } from '@src/types/expenses.ts';
import type { Activity, Attachment, Expense, Lodging, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const FILES_CACHE = 'surmai-files';

export type SavedTrip = {
  savedAt: number;
  trip: Trip;
  transportations: Transportation[];
  lodgings: Lodging[];
  activities: Activity[];
  expenses: Expense[];
  attachments: Attachment[];
  travellers: TravellerProfile[];
  collaborators: User[];
  // converted and totalled by the server; missing from trips saved before it was
  expenseSummary?: ExpenseSummary;
  files: string[];
  missingFiles: number;
};

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const userId = () => pb.authStore.record?.id;
const tripKey = (tripId: string) => `${userId()}/trip/${tripId}`;
const listKey = () => `${userId()}/trips`;

export const getSavedTrip = async (tripId: string) => {
  return userId() ? storeGet<SavedTrip>(tripKey(tripId)) : undefined;
};

export const getSavedTrips = async (): Promise<SavedTrip[]> => {
  const prefix = tripKey('');
  const keys = (await storeKeys()).filter((key) => key.startsWith(prefix));
  const saved = await Promise.all(keys.map((key) => storeGet<SavedTrip>(key)));
  return saved.filter((entry): entry is SavedTrip => !!entry);
};

export const getSavedTripList = async () => (userId() ? storeGet<Trip[]>(listKey()) : undefined);

export const putSavedTripList = (trips: Trip[]) => storeSet(listKey(), trips);

const deleteFiles = async (urls: string[]) => {
  if (urls.length === 0 || !globalThis.caches) return;
  const cache = await caches.open(FILES_CACHE);
  await Promise.all(urls.map((url) => cache.delete(url, { ignoreVary: true })));
};

export const putSavedTrip = async (saved: SavedTrip) => {
  const previous = await getSavedTrip(saved.trip.id);
  await storeSet(tripKey(saved.trip.id), saved);
  await deleteFiles((previous?.files || []).filter((url) => !saved.files.includes(url)));
  changed();
};

export const removeSavedTrip = async (tripId: string) => {
  const previous = await getSavedTrip(tripId);
  if (!previous) return;
  await storeDelete(tripKey(tripId));
  await deleteFiles(previous.files);
  changed();
};

/** Removes everything, or only what belongs to someone else. */
export const clearSavedData = async ({ keepCurrentUser = false } = {}) => {
  const keys = (await storeKeys()).filter((key) => !(keepCurrentUser && key.startsWith(`${userId()}/`)));
  await Promise.all(keys.map((key) => storeDelete(key)));
  if (!keepCurrentUser || keys.length > 0) {
    await globalThis.caches?.delete(FILES_CACHE);
  }
  changed();
};

const useSaved = <T>(read: () => Promise<T>, key: string) => {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let active = true;
    const load = () => {
      read()
        .then((result) => active && setValue(() => result))
        .catch((error) => console.log('Could not read saved data', error));
    };
    load();
    listeners.add(load);
    return () => {
      active = false;
      listeners.delete(load);
    };
    // `read` is a new function on every render, `key` says when it changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value;
};

export const useSavedTrip = (tripId: string) => useSaved(() => getSavedTrip(tripId), tripId);

export const useSavedTripIds = () => {
  return useSaved(async () => new Set((await getSavedTrips()).map((entry) => entry.trip.id)), 'ids');
};
