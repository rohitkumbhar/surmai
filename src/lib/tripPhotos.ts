import type { AlbumPhoto, TripAlbumPhotos } from '@src/types/photos.ts';

export type TripPhoto = AlbumPhoto & { albumId: string; albumName: string };

/** The day a photo was taken, compared as text: its clock is the one on the wall there, as with bookings. */
export const photoDay = (photo: Pick<AlbumPhoto, 'takenAt'>) => photo.takenAt.slice(0, 10);

/**
 * The photos of every album in the order they were taken. A photo that is in
 * two albums shows once.
 */
export const photosInOrder = (albums: TripAlbumPhotos[]): TripPhoto[] => {
  const photos = new Map<string, TripPhoto>();
  for (const album of albums) {
    for (const photo of album.photos) {
      if (!photos.has(photo.id)) photos.set(photo.id, { ...photo, albumId: album.id, albumName: album.name });
    }
  }
  return [...photos.values()].sort((a, b) => (a.takenAt < b.takenAt ? -1 : a.takenAt > b.takenAt ? 1 : 0));
};

/** The photos of each of these days (YYYY-MM-DD), and the ones of any other day. */
export const photosByDay = (photos: TripPhoto[], days: string[]) => {
  const byDay = new Map<string, TripPhoto[]>(days.map((day) => [day, []]));
  const other: TripPhoto[] = [];
  for (const photo of photos) (byDay.get(photoDay(photo)) || other).push(photo);
  return { byDay, other };
};

/** How many thumbnails show in a row this wide, leaving a place for "+N" when there are more. */
export const thumbnailsThatFit = (width: number, count: number, size: number, gap: number) => {
  const places = Math.max(1, Math.floor((width + gap) / (size + gap)));
  return count <= places ? count : places - 1;
};

const NO_ALBUM_KEY = 'surmai-no-photo-album';

/** The trips someone said they have no photos for, on this device. */
export const tripsWithoutPhotos = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(NO_ALBUM_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

export const setTripWithoutPhotos = (tripId: string) => {
  try {
    // Nobody is asked about a trip for long, so the last few are enough
    const trips = [...tripsWithoutPhotos().filter((id) => id !== tripId), tripId].slice(-20);
    localStorage.setItem(NO_ALBUM_KEY, JSON.stringify(trips));
  } catch {
    // Without storage, the question comes back the next time
  }
};
