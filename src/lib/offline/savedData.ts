/**
 * What is saved on this device for the signed-in user. Records are kept as the
 * server sent them, so that dates are converted when they are read, in whatever
 * time zone the device is in by then.
 */
import { useEffect, useState } from 'react';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { applyChanges, getOutbox, reloadOutbox, subscribeOutbox } from '@src/lib/offline/outbox.ts';
import { storeDelete, storeGet, storeKeys, storeSet } from '@src/lib/offline/store.ts';

import type { User } from '@src/types/auth.ts';
import type { ExpenseSummary } from '@src/types/expenses.ts';
import type {
  Activity,
  Attachment,
  Expense,
  JournalNote,
  Lodging,
  Transportation,
  TravellerProfile,
  Trip,
  TripListItem,
} from '@src/types/trips.ts';

export const FILES_CACHE = 'surmai-files';

/**
 * Browsers keep files, and the service worker that opens Surmai without a
 * connection, only for pages served over HTTPS or from localhost. Over plain
 * HTTP the trips are still saved, but not their documents.
 */
export const canSaveFiles = () => Boolean(globalThis.caches);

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
  // missing from trips saved before there were lists
  listItems?: TripListItem[];
  // missing from trips saved before there was a journal
  journal?: JournalNote[];
  // The names of its photo albums, to say that the photos need a connection
  albums?: string[];
  files: string[];
  missingFiles: number;
};

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

// Changes made on this device show in the saved copy until they are sent
subscribeOutbox(changed);

const userId = () => pb.authStore.record?.id;
const tripKey = (tripId: string) => `${userId()}/trip/${tripId}`;
const listKey = () => `${userId()}/trips`;

/** The trip as the server last sent it, without the changes made on this device. */
export const getServerCopy = async (tripId: string) => {
  return userId() ? storeGet<SavedTrip>(tripKey(tripId)) : undefined;
};

/** The trip as the server last sent it, with the changes not yet sent applied. */
export const getSavedTrip = async (tripId: string) => {
  const saved = await getServerCopy(tripId);
  return saved && applyChanges(saved, await getOutbox());
};

export const getSavedTrips = async (): Promise<SavedTrip[]> => {
  const prefix = tripKey('');
  const keys = (await storeKeys()).filter((key) => key.startsWith(prefix));
  const [saved, outbox] = await Promise.all([Promise.all(keys.map((key) => storeGet<SavedTrip>(key))), getOutbox()]);
  return saved.filter((entry): entry is SavedTrip => !!entry).map((entry) => applyChanges(entry, outbox));
};

export const getSavedTripList = async () => (userId() ? storeGet<Trip[]>(listKey()) : undefined);

export const putSavedTripList = (trips: Trip[]) => storeSet(listKey(), trips);

/** Whether the service worker can give the file at this address without the server. */
export const isFileSaved = async (url: string) => {
  if (!globalThis.caches || !globalThis.navigator?.serviceWorker?.controller) return false;
  const cache = await caches.open(FILES_CACHE);
  return Boolean(await cache.match(url, { ignoreVary: true }));
};

const deleteFiles = async (urls: string[]) => {
  if (urls.length === 0 || !globalThis.caches) return;
  const cache = await caches.open(FILES_CACHE);
  await Promise.all(urls.map((url) => cache.delete(url, { ignoreVary: true })));
};

export const putSavedTrip = async (saved: SavedTrip) => {
  const previous = await getServerCopy(saved.trip.id);
  await storeSet(tripKey(saved.trip.id), saved);
  await deleteFiles((previous?.files || []).filter((url) => !saved.files.includes(url)));
  changed();
};

/** Changes the server copy, with what the server answered to changes sent from here. */
export const updateServerCopy = async (tripId: string, update: (saved: SavedTrip) => SavedTrip) => {
  const saved = await getServerCopy(tripId);
  if (!saved) return;
  await storeSet(tripKey(tripId), update(saved));
  changed();
};

export const removeSavedTrip = async (tripId: string) => {
  const previous = await getServerCopy(tripId);
  if (!previous) return;
  await storeDelete(tripKey(tripId));
  await deleteFiles(previous.files);
  changed();
};

const UNSENT = /\/(outbox|conflicts)$/;

/**
 * Removes everything, or only what belongs to someone else. The changes other
 * people made on this device and have not sent yet are kept, even after they
 * were signed out by the server, so that they go out when that person signs in
 * here again.
 */
export const clearSavedData = async ({ keepCurrentUser = false } = {}) => {
  const mine = `${userId()}/`;
  const keys = (await storeKeys()).filter((key) => (key.startsWith(mine) ? !keepCurrentUser : !UNSENT.test(key)));
  await Promise.all(keys.map((key) => storeDelete(key)));
  if (!keepCurrentUser || keys.length > 0) {
    await globalThis.caches?.delete(FILES_CACHE);
  }
  await reloadOutbox();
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
