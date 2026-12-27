import { Button, Collapse, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import itinerary from '@src/components/trip/itinerary/Itinerary.module.css';
import classes from '@src/components/trip/photos/Photos.module.css';
import { Thumbnail } from '@src/components/trip/photos/Thumbnail.tsx';

import type { TripPhoto } from '@src/lib/tripPhotos.ts';

const AT_A_TIME = 60;

/** Photos of days the itinerary does not show, folded until someone wants them. */
export const OtherPhotos = ({
  tripId,
  photos,
  onOpen,
}: {
  tripId: string;
  photos: TripPhoto[];
  onOpen: (photo: TripPhoto) => void;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(AT_A_TIME);
  return (
    <section className={itinerary.day} data-empty={!open || undefined}>
      <UnstyledButton
        className={itinerary.dayHeader}
        w="100%"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
      >
        {open ? <IconChevronDown size={16} aria-hidden /> : <IconChevronRight size={16} aria-hidden />}
        <span className={itinerary.dayTitle}>{t('other_photos', 'Other photos')}</span>
        <span className={itinerary.nothing}>
          {t('other_photos_count', '{{count}} from days not shown here', { count: photos.length })}
        </span>
      </UnstyledButton>
      <Collapse expanded={open} id={id}>
        {open && (
          <div className={classes.strip}>
            <div className={classes.grid}>
              {photos.slice(0, shown).map((photo) => (
                <Thumbnail key={photo.id} tripId={tripId} photo={photo} visible onOpen={() => onOpen(photo)} />
              ))}
            </div>
            {photos.length > shown && (
              <Button variant="subtle" size="compact-sm" mt="xs" onClick={() => setShown(shown + AT_A_TIME)}>
                {t('photos_show_more', 'Show more')}
              </Button>
            )}
          </div>
        )}
      </Collapse>
    </section>
  );
};
