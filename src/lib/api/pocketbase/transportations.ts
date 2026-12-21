import { deleteAttachment } from '@src/lib/api/pocketbase/attachments.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { queueDelete, writeOrQueue } from '@src/lib/offline/writes.ts';
import { ALL_YEARS, convertSavedToBrowserDate, startDateInYearFilter } from '@src/lib/time.ts';

import type { CreateTransportation, Transportation } from '@src/types/trips.ts';

const transportations = pb.collection('transportations');

export const fetchTransportations = async (tripId?: string): Promise<Transportation[]> => {
  const filter = tripId ? `trip="${tripId}"` : undefined;
  const results = await transportations.getList(1, 1000, {
    filter,
    sort: 'departureTime',
  });
  return results.items as unknown as Transportation[];
};

export const listTransportations = async (tripId?: string): Promise<Transportation[]> => {
  const items = tripId
    ? await readTripPart(tripId, 'transportations', () => fetchTransportations(tripId))
    : await fetchTransportations();

  return items.map((entry) => {
    return {
      ...entry,
      departureTime: convertSavedToBrowserDate(entry.departureTime),
      arrivalTime: convertSavedToBrowserDate(entry.arrivalTime),
    } as unknown as Transportation;
  });
};

// The entries of the trips that start in a year, or of every trip with 'all'
export const listTransportationsByYear = async (year: string): Promise<Transportation[]> => {
  const results =
    year === ALL_YEARS
      ? { items: await transportations.getFullList({ sort: 'departureTime' }) }
      : await transportations.getList(1, 1000, {
          filter: startDateInYearFilter('trip.startDate', year),
          sort: 'departureTime',
        });

  return results.items.map((entry) => {
    return {
      ...entry,
      departureTime: convertSavedToBrowserDate(entry.departureTime),
      arrivalTime: convertSavedToBrowserDate(entry.arrivalTime),
    } as unknown as Transportation;
  });
};

export const deleteTransportation = (transportationId: string, tripId?: string) => {
  const live = () => transportations.delete(transportationId);
  if (!tripId) return live();
  return writeOrQueue(tripId, live, async () => {
    await queueDelete(tripId, 'transportations', transportationId);
    return true;
  });
};

export const updateTransportation = (transportationId: string, data: CreateTransportation): Promise<Transportation> => {
  return transportations.update(transportationId, data);
};

export const createTransportationEntry = (payload: CreateTransportation): Promise<Transportation> => {
  return transportations.create(payload);
};

export const saveTransportationAttachments = (transportationId: string, files: File[]) => {
  const formData = new FormData();
  files.forEach((f) => formData.append('attachments+', f));
  return transportations.update(transportationId, formData);
};

export const deleteTransportationAttachment = (transportationId: string, attachmentId: string) => {
  return transportations
    .update(transportationId, {
      'attachmentReferences-': [attachmentId],
    })
    .then(() => {
      return deleteAttachment(attachmentId);
    });
};
