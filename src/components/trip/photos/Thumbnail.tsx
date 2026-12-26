import { UnstyledButton } from '@mantine/core';
import { IconPhotoOff, IconPlayerPlayFilled } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/photos/Photos.module.css';
import { usePhoto } from '@src/components/trip/photos/usePhoto.ts';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';

/** A small square picture that opens the large one. */
export const Thumbnail = ({
  tripId,
  photo,
  visible,
  onOpen,
}: {
  tripId: string;
  photo: TripPhoto;
  visible: boolean;
  onOpen: () => void;
}) => {
  const { t } = useTranslation();
  const { url, failed } = usePhoto(tripId, photo, 'thumbnail', visible);
  const when = dayjs(photo.takenAt).format('LL LT');
  return (
    <UnstyledButton
      className={classes.photo}
      onClick={onOpen}
      aria-label={
        photo.video ? t('photo_video_of', 'Video, {{when}}', { when }) : t('photo_of', 'Photo, {{when}}', { when })
      }
    >
      {url && <img src={url} alt="" draggable={false} />}
      {failed && (
        <span className={classes.missing}>
          <IconPhotoOff size={20} aria-hidden />
        </span>
      )}
      {photo.video && !failed && <IconPlayerPlayFilled className={classes.play} aria-hidden />}
    </UnstyledButton>
  );
};
