import { deleteAttachment } from '@src/lib/api/pocketbase/attachments.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { queueDelete, writeOrQueue } from '@src/lib/offline/writes.ts';
import { ALL_YEARS, convertSavedToBrowserDate, startDateInYearFilter } from '@src/lib/time.ts';

import type { Activity, CreateActivity } from '@src/types/trips.ts';

const activities = pb.collection('activities');
export const fetchActivities = async (tripId?: string): Promise<Activity[]> => {
  const filter = tripId ? `trip="${tripId}"` : undefined;
  const results = await activities.getList(1, 1000, {
    filter,
    sort: 'startDate',
  });
  return results.items as unknown as Activity[];
};

export const listActivities = async (tripId?: string): Promise<Activity[]> => {
  const items = tripId
    ? await readTripPart(tripId, 'activities', () => fetchActivities(tripId))
    : await fetchActivities();

  // @ts-expect-error type is correct
  return items.map((entry) => {
    return {
      ...entry,
      startDate: convertSavedToBrowserDate(entry.startDate),
      endDate: convertSavedToBrowserDate(entry.endDate),
    };
  });
};

// The entries of the trips that start in a year, or of every trip with 'all'
export const listActivitiesByYear = async (year: string): Promise<Activity[]> => {
  const results =
    year === ALL_YEARS
      ? { items: await activities.getFullList({ sort: 'startDate' }) }
      : await activities.getList(1, 1000, { filter: startDateInYearFilter('trip.startDate', year), sort: 'startDate' });

  // @ts-expect-error type is correct
  return results.items.map((entry) => {
    return {
      ...entry,
      startDate: convertSavedToBrowserDate(entry.startDate),
      endDate: convertSavedToBrowserDate(entry.endDate),
    };
  });
};

export const createActivityEntry = (payload: CreateActivity): Promise<Activity> => {
  return activities.create(payload);
};

export const updateActivityEntry = (activityId: string, payload: CreateActivity): Promise<Activity> => {
  return activities.update(activityId, payload);
};

export const deleteActivity = (activityId: string, tripId?: string) => {
  const live = () => activities.delete(activityId);
  if (!tripId) return live();
  return writeOrQueue(tripId, live, async () => {
    await queueDelete(tripId, 'activities', activityId);
    return true;
  });
};

export const saveActivityAttachments = (activityId: string, files: File[]) => {
  const formData = new FormData();
  files.forEach((f) => formData.append('attachments+', f));
  return activities.update(activityId, formData);
};

export const deleteActivityAttachments = (activityId: string, attachmentId: string) => {
  return activities
    .update(activityId, {
      'attachmentReferences-': [attachmentId],
    })
    .then(() => {
      return deleteAttachment(attachmentId);
    });
};
