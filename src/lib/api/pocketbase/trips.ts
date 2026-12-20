import dayjs from 'dayjs';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { asReadOnly, readTripPart, readWithFallback } from '@src/lib/offline/readWithFallback.ts';
import { getSavedTrip, getSavedTripList, removeSavedTrip } from '@src/lib/offline/savedData.ts';
import { queueUpdate, writeOrQueue } from '@src/lib/offline/writes.ts';
import { startDateInYearFilter } from '@src/lib/time.ts';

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

export const createTrip = async (data: NewTrip) => {
  return (await trips.create(data)) as Trip;
};

export const fetchTrip = (tripId: string): Promise<Trip> => {
  return trips.getOne<Trip>(tripId);
};

export const getTrip = async (tripId: string): Promise<Trip> => {
  try {
    // Parts of a saved trip can be changed offline, so it keeps the access the server gave
    return await readWithFallback(
      () => fetchTrip(tripId),
      async () => (await getSavedTrip(tripId))?.trip,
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
  return list?.filter((trip) => include(String(trip.endDate))).map(asReadOnly);
};

export const listUpcomingTrips = async (): Promise<Trip[]> => {
  const threshold = dayjs().format('YYYY-MM-DD');
  return readWithFallback(
    () =>
      trips.getFullList<Trip>({
        sort: 'startDate',
        filter: `endDate >= "${threshold}"`,
      }),
    () => savedTrips((endDate) => endDate >= threshold)
  );
};

export const listPastTrips = async (): Promise<Trip[]> => {
  const threshold = dayjs().format('YYYY-MM-DD');
  return readWithFallback(
    () =>
      trips.getFullList<Trip>({
        sort: '-endDate',
        filter: `endDate < "${threshold}"`,
      }),
    async () => (await savedTrips((endDate) => endDate < threshold))?.reverse()
  );
};

export const listAllTrips = async (): Promise<Trip[]> => {
  return trips.getFullList<Trip>({
    sort: '-startDate',
  });
};

export const listTripsByYear = async (year: string): Promise<Trip[]> => {
  const filter = startDateInYearFilter('startDate', year);
  return trips.getFullList<Trip>({
    sort: '-startDate',
    filter,
  });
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
  return trips.update(tripId, data);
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
