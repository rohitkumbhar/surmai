import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { newRecordId } from '@src/lib/offline/outbox.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { updateServerCopy } from '@src/lib/offline/savedData.ts';
import { withTripLock } from '@src/lib/offline/tripLock.ts';
import { queueCreate, queueDelete, queueUpdate, writeOrQueue } from '@src/lib/offline/writes.ts';

import type { JournalNote } from '@src/types/trips.ts';

const COLLECTION = 'trip_journal';
const journal = pb.collection(COLLECTION);

export const fetchJournal = (tripId: string): Promise<JournalNote[]> =>
  journal.getFullList<JournalNote>({ filter: `trip="${tripId}"`, sort: 'day,created' });

/** Every note people wrote about the days of a trip, day by day. */
export const listTripJournal = async (tripId: string): Promise<JournalNote[]> => {
  const notes = await readTripPart(tripId, 'journal', async () => {
    const live = await fetchJournal(tripId);
    // Writing a note reads the journal again but not the rest of the trip, so
    // the saved copy is brought up to date here rather than by saving it whole
    withTripLock(tripId, () => updateServerCopy(tripId, (saved) => ({ ...saved, journal: live }))).catch((error) =>
      console.log('Could not save the journal for offline use', error)
    );
    return live;
  });
  return notes || [];
};

/**
 * Adds a note by the signed-in user about a day (YYYY-MM-DD). The id is chosen
 * here, so that a note sent again after a lost answer is not added twice.
 */
export const createJournalNote = (tripId: string, day: string, text: string): Promise<JournalNote> => {
  const id = newRecordId();
  const values = { day: `${day} 00:00:00.000Z`, text, author: pb.authStore.record?.id };
  return writeOrQueue(
    tripId,
    () => journal.create<JournalNote>({ ...values, id, trip: tripId }),
    () => queueCreate<JournalNote>(tripId, COLLECTION, values, id)
  );
};

export const updateJournalNote = (tripId: string, noteId: string, text: string): Promise<JournalNote> =>
  writeOrQueue(
    tripId,
    () => journal.update<JournalNote>(noteId, { text }),
    () => queueUpdate<JournalNote>(tripId, COLLECTION, noteId, { text })
  );

export const deleteJournalNote = (tripId: string, noteId: string): Promise<unknown> =>
  writeOrQueue<unknown>(
    tripId,
    () => journal.delete(noteId),
    () => queueDelete(tripId, COLLECTION, noteId)
  );

/** Which of these trips the signed-in user wrote a note about. */
export const listTripsWithMyNotes = async (tripIds: string[]): Promise<string[]> => {
  if (tripIds.length === 0) return [];
  const trips = tripIds.map((id) => pb.filter('trip = {:id}', { id })).join(' || ');
  const mine = pb.filter('author = {:id}', { id: pb.authStore.record?.id });
  const notes = await journal.getFullList<JournalNote>({ filter: `${mine} && (${trips})`, fields: 'trip' });
  return [...new Set(notes.map((note) => note.trip))];
};
