/** Copies trips from the server to this device. Nothing is sent back. */
import dayjs from 'dayjs';

import { fetchActivities } from '@src/lib/api/pocketbase/activities.ts';
import { fetchTripAttachments, withFileToken } from '@src/lib/api/pocketbase/attachments.ts';
import { fetchExpenses, fetchTripExpenseSummary } from '@src/lib/api/pocketbase/expenses.ts';
import { fetchJournal } from '@src/lib/api/pocketbase/journal.ts';
import { fetchListItems } from '@src/lib/api/pocketbase/list_items.ts';
import { fetchLodgings } from '@src/lib/api/pocketbase/lodgings.ts';
import { listTripAlbums } from '@src/lib/api/pocketbase/photos.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { fetchTransportations } from '@src/lib/api/pocketbase/transportations.ts';
import { fetchTripTravellerProfiles } from '@src/lib/api/pocketbase/traveller_profiles.ts';
import { fetchCollaborators, fetchTrip, getAttachmentUrl, listAllTrips } from '@src/lib/api/pocketbase/trips.ts';
import {
  clearSavedData,
  FILES_CACHE,
  getSavedTrips,
  putSavedTrip,
  putSavedTripList,
  removeSavedTrip,
} from '@src/lib/offline/savedData.ts';
import { withTripLock } from '@src/lib/offline/tripLock.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';

/** Returns how many of the files could not be stored. */
const storeFiles = async (urls: string[]) => {
  if (!globalThis.caches) return urls.length;

  const cache = await caches.open(FILES_CACHE);
  let missing = 0;
  for (const url of urls) {
    try {
      // File names are unique per upload, so a stored file never goes stale.
      // It is stored without the token, which would be another one each time
      if (await cache.match(url, { ignoreVary: true })) continue;
      const response = await fetch(await withFileToken(url));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await cache.put(url, response);
    } catch (error) {
      console.log('Could not save file', url, error);
      missing++;
    }
  }
  return missing;
};

const download = async (tripId: string): Promise<SavedTrip> => {
  const trip = await fetchTrip(tripId);
  const [
    transportations,
    lodgings,
    activities,
    expenses,
    expenseSummary,
    listItems,
    journal,
    attachments,
    travellers,
    collaborators,
    albums,
  ] = await Promise.all([
    fetchTransportations(tripId),
    fetchLodgings(tripId),
    fetchActivities(tripId),
    fetchExpenses(tripId),
    fetchTripExpenseSummary(tripId),
    fetchListItems(tripId),
    fetchJournal(tripId),
    fetchTripAttachments(tripId),
    fetchTripTravellerProfiles(trip.travellers || []),
    fetchCollaborators(tripId),
    // Not worth failing for
    listTripAlbums(tripId)
      .then((list) => list.map((album) => album.name))
      .catch(() => []),
  ]);

  const files = attachments.map((attachment) => getAttachmentUrl(attachment, attachment.file));
  if (trip.coverImage) {
    files.push(getAttachmentUrl(trip, trip.coverImage, { thumb: '300x125' }));
  }
  const missingFiles = await storeFiles(files);

  const saved = {
    savedAt: Date.now(),
    trip,
    transportations,
    lodgings,
    activities,
    expenses,
    attachments,
    travellers,
    collaborators,
    expenseSummary,
    listItems,
    journal,
    albums,
    files,
    missingFiles,
  };
  await putSavedTrip(saved);
  return saved;
};

const running = new Map<string, Promise<SavedTrip>>();

/**
 * Saves a trip. A call made while one is running saves again afterwards,
 * unless it is happy with the one running.
 */
export const saveTrip = (tripId: string, { orRunning = false } = {}): Promise<SavedTrip> => {
  if (!pb.authStore.isValid) {
    return Promise.reject(new Error('Not signed in'));
  }

  const previous = running.get(tripId);
  if (orRunning && previous) return previous;
  const next = (previous ? previous.catch(() => {}) : Promise.resolve()).then(() =>
    withTripLock(tripId, () => download(tripId))
  );
  running.set(tripId, next);
  return next.finally(() => {
    if (running.get(tripId) === next) running.delete(tripId);
  });
};

/** Saves every current and upcoming trip, and refreshes the ones already saved. */
export const saveAllTrips = async () => {
  if (!pb.authStore.isValid) return;

  // Browsers may otherwise clear the saved data when space runs low
  await globalThis.navigator?.storage?.persist?.();
  await clearSavedData({ keepCurrentUser: true });

  const trips = await listAllTrips();
  await putSavedTripList(trips);

  // Drop trips that were deleted or are no longer shared with this user
  const saved = new Set((await getSavedTrips()).map((entry) => entry.trip.id));
  const current = new Set(trips.map((trip) => trip.id));
  for (const tripId of saved) {
    if (!current.has(tripId)) await removeSavedTrip(tripId);
  }

  const today = dayjs().format('YYYY-MM-DD');
  for (const trip of trips) {
    // listAllTrips gives the end as this browser's end of the trip's last day
    if (dayjs(trip.endDate).format('YYYY-MM-DD') >= today || saved.has(trip.id)) {
      // A trip just synced is being saved already
      await saveTrip(trip.id, { orRunning: true }).catch((error) => console.log('Could not save trip', trip.id, error));
    }
  }
};
