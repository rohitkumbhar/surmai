import dayjs from 'dayjs';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { dayEnd, dayStart, dayString, toStoredDay } from '@src/lib/localTime.ts';
import { asReadOnly, readTripPart, readWithFallback } from '@src/lib/offline/readWithFallback.ts';
import { getSavedTrip, getSavedTripList, removeSavedTrip } from '@src/lib/offline/savedData.ts';
import { queueUpdate, writeOrQueue } from '@src/lib/offline/writes.ts';
import { ALL_YEARS, startDateInYearFilter } from '@src/lib/time.ts';

import type { User } from '@src/types/auth.ts';
import type {
  Activity,
  Attachment,
  Collaborator,
  Lodging,
  NewTrip,
  Transportation,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';
import type { ClientResponseError } from 'pocketbase';

const trips = pb.collection('trips');

/*
  The rest of the app reads startDate and endDate as this browser's local
  midnight and end of day. A trip's days are the same everywhere, so those
  are set from the days, which shows a trip created in Paris on the same days
  in New York. A trip whose days the server has not worked out yet is read as
  it was saved.
*/
export const withLocalDates = <T extends Pick<Trip, 'startDay' | 'endDay' | 'startDate' | 'endDate'>>(trip: T): T => {
  if (!trip?.startDay || !trip?.endDay) {
    return trip;
  }
  return { ...trip, startDate: dayStart(trip.startDay), endDate: dayEnd(trip.endDay) };
};

/*
  Sends the days along with the dates an older app would have sent, so both
  this app and older ones read the trip right.
*/
const withDays = <T extends Partial<Trip>>(data: T): T => {
  const days: Partial<Trip> = {};
  if (data.startDate) {
    days.startDay = toStoredDay(data.startDate);
  }
  if (data.endDate) {
    days.endDay = toStoredDay(data.endDate);
  }
  return { ...data, ...days };
};

/** The last day of a trip, YYYY-MM-DD, for comparing with today. */
const lastDay = (trip: Trip) => (trip.endDay ? dayString(trip.endDay) : String(trip.endDate));

export const createTrip = async (data: NewTrip) => {
  return withLocalDates((await trips.create(withDays(data))) as Trip);
};

export const fetchTrip = async (tripId: string): Promise<Trip> => {
  return withLocalDates(await trips.getOne<Trip>(tripId));
};

export const getTrip = async (tripId: string): Promise<Trip> => {
  try {
    // Parts of a saved trip can be changed offline, so it keeps the access the server gave
    return await readWithFallback(
      () => fetchTrip(tripId),
      async () => {
        const saved = (await getSavedTrip(tripId))?.trip;
        return saved && withLocalDates(saved);
      },
      tripId
    );
  } catch (error) {
    // Deleted, or no longer shared with this user
    if ((error as ClientResponseError).status === 404) {
      await removeSavedTrip(tripId);
    }
    throw error;
  }
};

const savedTrips = async (include: (endDate: string) => boolean) => {
  const list = await getSavedTripList();
  return list
    ?.filter((trip) => include(lastDay(trip)))
    .map(asReadOnly)
    .map(withLocalDates);
};

// Today, here, against each trip's last day. A trip whose days were never
// worked out is compared by its saved end, as before.
const endsFromToday = (today: string) =>
  `(endDay != "" && endDay >= "${today}") || (endDay = "" && endDate >= "${today}")`;
const endedBefore = (today: string) => `(endDay != "" && endDay < "${today}") || (endDay = "" && endDate < "${today}")`;

export const listUpcomingTrips = async (): Promise<Trip[]> => {
  const threshold = dayjs().format('YYYY-MM-DD');
  const list = await readWithFallback(
    () =>
      trips.getFullList<Trip>({
        sort: 'startDay,startDate',
        filter: endsFromToday(threshold),
      }),
    () => savedTrips((endDate) => endDate >= threshold)
  );
  return list.map(withLocalDates);
};

export const listPastTrips = async (): Promise<Trip[]> => {
  const threshold = dayjs().format('YYYY-MM-DD');
  const list = await readWithFallback(
    () =>
      trips.getFullList<Trip>({
        sort: '-endDay,-endDate',
        filter: endedBefore(threshold),
      }),
    async () => (await savedTrips((endDate) => endDate < threshold))?.reverse()
  );
  return list.map(withLocalDates);
};

export const listAllTrips = async (): Promise<Trip[]> => {
  const list = await trips.getFullList<Trip>({
    sort: '-startDay,-startDate',
  });
  return list.map(withLocalDates);
};

export const listTripsByYear = async (year: string): Promise<Trip[]> => {
  if (year === ALL_YEARS) return listAllTrips();
  const filter = startDateInYearFilter('startDate', year);
  const list = await trips.getFullList<Trip>({
    sort: '-startDay,-startDate',
    filter,
  });
  return list.map(withLocalDates);
};

export const fetchCollaborators = (tripId: string): Promise<User[]> => {
  return pb.send(`/api/surmai/trip/${tripId}/collaborators`, {
    method: 'GET',
  });
};

export const listCollaborators = ({ tripId }: { tripId: string }): Promise<User[]> => {
  return readTripPart(tripId, 'collaborators', () => fetchCollaborators(tripId));
};

export const updateTrip = (tripId: string, data: Trip) => {
  return trips.update(tripId, withDays(data));
};

export const deleteTrip = (tripId: string) => {
  return trips.delete(tripId);
};

export const getAttachmentUrl = (
  record: Trip | Transportation | Lodging | Activity | User | Attachment | TravellerProfile,
  fileName: string,
  options?: { [key: string]: string }
) => {
  return pb.files.getURL(record, fileName, options);
};

export const uploadTripCoverImage = (tripId: string, coverImage: File | Blob) => {
  const formData = new FormData();
  formData.append('coverImage', coverImage);
  return trips.update(tripId, formData);
};

export const addCollaborators = (tripId: string, userIds: string[]): Promise<Collaborator> => {
  return trips.update(tripId, {
    'collaborators+': userIds,
  });
};

export const deleteCollaborator = (tripId: string, userId: string): Promise<Collaborator> => {
  return trips.update(tripId, {
    'collaborators-': userId,
  });
};

export const saveTripNotes = (tripId: string, notes: string): Promise<Trip> => {
  return writeOrQueue(
    tripId,
    () => trips.update<Trip>(tripId, { notes }),
    () => queueUpdate<Trip>(tripId, 'trips', tripId, { notes })
  );
};

export const exportTripData = async (tripId: string) => {
  return pb
    .send(`/api/surmai/trip/${tripId}/export`, {
      method: 'POST',
    })
    .then((response) => {
      return Uint8Array.from(atob(response.data), (c) => c.charCodeAt(0));
    });
};

export const importTripData = async (file: File) => {
  const formData = new FormData();
  formData.append('tripData', file);
  return await pb.send(`/api/surmai/trip/import`, {
    method: 'POST',
    body: formData,
  });
};

export const exportCalendar = ({ tripId }: { tripId: string }) => {
  return pb
    .send(`/api/surmai/trip/${tripId}/calendar`, {
      method: 'POST',
    })
    .then((response) => {
      return response;
    });
};
