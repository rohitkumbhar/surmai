import { deleteAttachment } from '@src/lib/api/pocketbase/attachments.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { queueDelete, writeOrQueue } from '@src/lib/offline/writes.ts';
import { ALL_YEARS, convertSavedToBrowserDate, startDateInYearFilter } from '@src/lib/time.ts';

import type { CreateLodging, Lodging } from '@src/types/trips.ts';

const lodgings = pb.collection('lodgings');

export const fetchLodgings = async (tripId?: string): Promise<Lodging[]> => {
  const filter = tripId ? `trip="${tripId}"` : undefined;
  const results = await lodgings.getList(1, 1000, {
    filter,
    sort: 'startDate',
  });
  return results.items as unknown as Lodging[];
};

export const listLodgings = async (tripId?: string): Promise<Lodging[]> => {
  const items = tripId ? await readTripPart(tripId, 'lodgings', () => fetchLodgings(tripId)) : await fetchLodgings();

  return items.map((entry) => {
    return {
      ...entry,
      startDate: convertSavedToBrowserDate(entry.startDate),
      endDate: convertSavedToBrowserDate(entry.endDate),
    } as unknown as Lodging;
  });
};

// The entries of the trips that start in a year, or of every trip with 'all'
export const listLodgingsByYear = async (year: string): Promise<Lodging[]> => {
  const results =
    year === ALL_YEARS
      ? { items: await lodgings.getFullList({ sort: 'startDate' }) }
      : await lodgings.getList(1, 1000, { filter: startDateInYearFilter('trip.startDate', year), sort: 'startDate' });

  return results.items.map((entry) => {
    return {
      ...entry,
      startDate: convertSavedToBrowserDate(entry.startDate),
      endDate: convertSavedToBrowserDate(entry.endDate),
    } as unknown as Lodging;
  });
};

export const createLodgingEntry = (payload: CreateLodging): Promise<Lodging> => {
  return lodgings.create(payload);
};

export const updateLodgingEntry = (lodgingId: string, payload: CreateLodging): Promise<Lodging> => {
  return lodgings.update(lodgingId, payload);
};

export const deleteLodging = (lodgingId: string, tripId?: string) => {
  const live = () => lodgings.delete(lodgingId);
  if (!tripId) return live();
  return writeOrQueue(tripId, live, async () => {
    await queueDelete(tripId, 'lodgings', lodgingId);
    return true;
  });
};

export const saveLodgingAttachments = (lodgingId: string, files: File[]) => {
  const formData = new FormData();
  files.forEach((f) => formData.append('attachments+', f));
  return lodgings.update(lodgingId, formData);
};

export const deleteLodgingAttachments = (lodgingId: string, attachmentId: string) => {
  return lodgings
    .update(lodgingId, {
      'attachmentReferences-': [attachmentId],
    })
    .then(() => {
      return deleteAttachment(attachmentId);
    });
};
