import { ActionIcon, Loader, Modal } from '@mantine/core';
import { useWindowEvent } from '@mantine/hooks';
import { IconChevronLeft, IconChevronRight, IconPhotoOff, IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/photos/Photos.module.css';
import { loadPhoto } from '@src/components/trip/photos/photoStore.ts';
import { usePhoto } from '@src/components/trip/photos/usePhoto.ts';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';
import type { TouchEvent } from 'react';

const SWIPE = 50;

const LargePhoto = ({ tripId, photo, alt }: { tripId: string; photo: TripPhoto; alt: string }) => {
  const { t } = useTranslation();
  // Immich can make its large pictures as JPEG XL, which not every browser shows
  const [unreadable, setUnreadable] = useState(false);
  const small = usePhoto(tripId, photo, 'thumbnail');
  const large = usePhoto(tripId, photo, 'preview');
  const url = unreadable ? small.url : large.url || small.url;
  const failed = !url && (unreadable || large.failed) && small.failed;
  return (
    <div className={classes.viewerPicture}>
      {url && <img src={url} alt={alt} draggable={false} onError={() => url === large.url && setUnreadable(true)} />}
      {!url && !failed && <Loader color="white" type="dots" />}
      {failed && (
        <span>
          <IconPhotoOff size={32} aria-hidden /> {t('photo_failed', 'This photo cannot be shown now.')}
        </span>
      )}
      {photo.video && !failed && <IconPlayerPlayFilled className={classes.play} aria-hidden />}
    </div>
  );
};

/** One photo on the whole screen, with the arrow keys, buttons or a swipe for the others. */
export const PhotoViewer = ({
  tripId,
  photos,
  photo,
  onShow,
  onClose,
}: {
  tripId: string;
  photos: TripPhoto[];
  photo: TripPhoto;
  onShow: (photo: TripPhoto) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const index = photos.findIndex((other) => other.id === photo.id);
  const previous = index > 0 ? photos[index - 1] : undefined;
  const next = index >= 0 ? photos[index + 1] : undefined;
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Back to the thumbnail it was opened from, once it closes
  const [openedFrom] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true });
    },
    [openedFrom]
  );

  // The next one is there by the time someone goes to it
  useEffect(() => {
    if (next) loadPhoto(tripId, next, 'preview', () => true).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, next?.id]);

  // On the window, so that the arrows work wherever the focus is
  useWindowEvent('keydown', (event) => {
    const target = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined;
    if (target) onShow(target);
  });
  const onTouchStart = (event: TouchEvent) => {
    // Two fingers are zooming in
    touch.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || (window.visualViewport?.scale || 1) > 1.05) return;
    const x = event.changedTouches[0].clientX - start.x;
    const y = event.changedTouches[0].clientY - start.y;
    if (Math.abs(x) < SWIPE || Math.abs(x) < Math.abs(y)) return;
    const target = x > 0 ? previous : next;
    if (target) onShow(target);
  };

  const taken = dayjs(photo.takenAt);
  const when = `${taken.format('dddd')}, ${taken.format('LL')}, ${taken.format('LT')}`;
  return (
    <Modal.Root opened onClose={onClose} fullScreen>
      <Modal.Content className={classes.viewerContent} aria-label={t('photo_viewer', 'Photos')}>
        <Modal.Body className={classes.viewerBody}>
          <div className={classes.viewerBar}>
            <div className={classes.viewerCaption} aria-live="polite">
              <b>{when}</b>
              <span>
                {photo.albumName} · {t('photo_position', '{{n}} of {{total}}', { n: index + 1, total: photos.length })}
                {photo.video && ` · ${t('photo_video_note', 'Video, plays in Immich only')}`}
              </span>
            </div>
            <ActionIcon
              size={44}
              className={classes.viewerButton}
              onClick={onClose}
              aria-label={t('close', 'Close')}
              data-autofocus
            >
              <IconX size={22} />
            </ActionIcon>
          </div>
          <div className={classes.viewerStage} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <LargePhoto key={photo.id} tripId={tripId} photo={photo} alt={t('photo_of', 'Photo, {{when}}', { when })} />
            {/* Kept in place at either end, so that the keyboard does not lose its button */}
            <div className={classes.viewerStep} data-side="previous">
              <ActionIcon
                size={44}
                radius="xl"
                className={classes.viewerButton}
                onClick={() => previous && onShow(previous)}
                aria-disabled={!previous}
                style={{ opacity: previous ? 1 : 0.35 }}
                aria-label={t('photo_previous', 'Previous photo')}
              >
                <IconChevronLeft size={24} />
              </ActionIcon>
            </div>
            <div className={classes.viewerStep} data-side="next">
              <ActionIcon
                size={44}
                radius="xl"
                className={classes.viewerButton}
                onClick={() => next && onShow(next)}
                aria-disabled={!next}
                style={{ opacity: next ? 1 : 0.35 }}
                aria-label={t('photo_next', 'Next photo')}
              >
                <IconChevronRight size={24} />
              </ActionIcon>
            </div>
          </div>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
};
