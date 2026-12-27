import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { albumProblem } from '@src/components/trip/photos/albumProblem.ts';
import classes from '@src/components/trip/photos/Photos.module.css';

import type { TripAlbumPhotos } from '@src/types/photos.ts';

/** Why photos are missing: one line for each album that cannot be shown whole. */
export const PhotoNotes = ({
  albums = [],
  failed,
  savedAlbums = [],
}: {
  albums?: TripAlbumPhotos[];
  failed: boolean;
  savedAlbums?: string[];
}) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const notes: string[] = [];
  if (offline) {
    if (savedAlbums.length > 0)
      notes.push(t('photos_offline', 'The photos of this trip need a connection to your server.'));
  } else if (failed) {
    notes.push(t('photos_failed', 'The photos of this trip could not be loaded.'));
  } else {
    for (const album of albums) {
      const problem = albumProblem(album.state, album.name, t);
      if (problem) notes.push(problem);
      if (album.more) {
        notes.push(
          t('album_more_photos', '"{{name}}" has more photos than Surmai can show. These are the first {{total}}.', {
            name: album.name,
            total: album.photos.length.toLocaleString(),
          })
        );
      }
    }
  }
  if (notes.length === 0) return null;
  return (
    <div role="status">
      {notes.map((note) => (
        <p key={note} className={classes.note}>
          {note}
        </p>
      ))}
    </div>
  );
};
