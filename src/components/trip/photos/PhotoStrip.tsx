import { UnstyledButton } from '@mantine/core';
import { useElementSize, useIntersection, useMergedRef } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/photos/Photos.module.css';
import { Thumbnail } from '@src/components/trip/photos/Thumbnail.tsx';
import { thumbnailsThatFit } from '@src/lib/tripPhotos.ts';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';

// The gap between two photos for each pixel of their size, as in Photos.module.css
const GAP = 6 / 72;

/** The photos of one day: a single row, with the rest behind "+38". */
export const PhotoStrip = ({
  tripId,
  photos,
  label,
  after,
  onOpen,
}: {
  tripId: string;
  photos: TripPhoto[];
  label: string;
  /** There are bookings above it on the day */
  after?: boolean;
  onOpen: (photo: TripPhoto) => void;
}) => {
  const { t } = useTranslation();
  // The row is as high as a photo, whose size follows the text size someone chose
  const { ref: sizeRef, width, height } = useElementSize();
  // Pictures load shortly before they scroll into view
  const { ref: viewRef, entry } = useIntersection({ rootMargin: '300px' });
  const ref = useMergedRef(sizeRef, viewRef);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (entry?.isIntersecting) setSeen(true);
  }, [entry?.isIntersecting]);

  const fit = width > 0 && height > 0 ? thumbnailsThatFit(width, photos.length, height, height * GAP) : 0;
  const hidden = photos.length - fit;

  return (
    <div className={classes.strip} data-after={after || undefined}>
      <div ref={ref} className={classes.photos} role="group" aria-label={label}>
        {photos.slice(0, fit).map((photo) => (
          <Thumbnail key={photo.id} tripId={tripId} photo={photo} visible={seen} onOpen={() => onOpen(photo)} />
        ))}
        {fit > 0 && hidden > 0 && (
          <UnstyledButton
            className={classes.more}
            onClick={() => onOpen(photos[fit])}
            aria-label={t('photos_more', '{{count}} more photos', { count: hidden })}
          >
            +{hidden}
          </UnstyledButton>
        )}
      </div>
    </div>
  );
};
