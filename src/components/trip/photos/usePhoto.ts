import { useEffect, useState } from 'react';

import { loadPhoto } from '@src/components/trip/photos/photoStore.ts';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';
import type { PhotoSize } from '@src/types/photos.ts';

/** Loads a picture once it is wanted, such as when it scrolls into view. */
export const usePhoto = (tripId: string, photo: TripPhoto, size: PhotoSize, wanted = true) => {
  const id = `${photo.albumId}/${photo.id}/${size}`;
  const [loaded, setLoaded] = useState<{ id: string; url?: string; failed?: boolean }>({ id });

  useEffect(() => {
    if (!wanted) return;
    let active = true;
    loadPhoto(tripId, photo, size, () => active)
      .then((url) => active && setLoaded({ id, url }))
      .catch(() => active && setLoaded({ id, failed: true }));
    return () => {
      active = false;
    };
    // The photo is the one `id` names; its object is new with every list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, id, wanted]);

  // What was loaded for the photo before this one is not shown in its place
  return loaded.id === id ? { url: loaded.url, failed: !!loaded.failed } : { url: undefined, failed: false };
};
