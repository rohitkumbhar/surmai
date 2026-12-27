import { fetchTripPhoto } from '@src/lib/api';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';
import type { PhotoSize } from '@src/types/photos.ts';

// So that a page full of photos leaves room for everything else the app asks for
const AT_ONCE = 6;
// Large ones are given up again; going back to one loads it anew
const KEEP_LARGE = 24;

type Job = { start: () => void; wanted: () => boolean; drop: () => void };

type Picture = { url: Promise<string>; wantedBy: (() => boolean)[] };

const pictures = new Map<string, Picture>();
const large: string[] = [];
const waiting: Job[] = [];
let running = 0;

const next = () => {
  while (running < AT_ONCE && waiting.length > 0) {
    const job = waiting.shift()!;
    if (!job.wanted()) {
      job.drop();
      continue;
    }
    running++;
    job.start();
  }
};

/** Nobody is waiting for the picture any more. */
export class NotWanted extends Error {}

const forget = (key: string) => {
  const picture = pictures.get(key);
  pictures.delete(key);
  picture?.url.then((url) => URL.revokeObjectURL(url)).catch(() => {});
};

/**
 * The address of a picture in memory, where it stays for the visit. Thumbnails
 * wait their turn, and are skipped when they are off the page by then. The
 * large picture someone just opened does not wait.
 */
export const loadPhoto = (
  tripId: string,
  photo: TripPhoto,
  size: PhotoSize,
  wanted: () => boolean
): Promise<string> => {
  // With the user, for when someone else signs in without leaving the page
  const key = [pb.authStore.record?.id, tripId, photo.albumId, photo.id, size].join('/');
  const existing = pictures.get(key);
  if (existing) {
    existing.wantedBy.push(wanted);
    return existing.url;
  }

  const wantedBy = [wanted];
  const load = async () => URL.createObjectURL(await fetchTripPhoto(tripId, photo.albumId, photo.id, size));
  const url =
    size === 'preview'
      ? load()
      : new Promise<string>((resolve, reject) => {
          const start = () =>
            void load()
              .then(resolve, reject)
              .finally(() => {
                running--;
                next();
              });
          waiting.push({ start, wanted: () => wantedBy.some((still) => still()), drop: () => reject(new NotWanted()) });
        });
  pictures.set(key, { url, wantedBy });
  // One that failed is asked for again the next time it is on the page
  url.catch(() => pictures.delete(key));

  if (size === 'preview') {
    large.push(key);
    if (large.length > KEEP_LARGE) forget(large.shift()!);
  } else {
    next();
  }
  return url;
};
