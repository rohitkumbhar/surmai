import { Button, Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/home/Home.module.css';
import { openPhotoAlbums } from '@src/components/trip/basic/tripActions.ts';
import { listTripsWithAlbums } from '@src/lib/api';
import { tripPhase } from '@src/lib/tripPhase.ts';
import { setTripWithoutPhotos, tripsWithoutPhotos } from '@src/lib/tripPhotos.ts';

import type { Trip } from '@src/types/trips.ts';

const DAYS_AFTER = 14;

/** Offers to add the photos of a trip that ended in the last two weeks. */
export const AddPhotosCard = ({ trips }: { trips: Trip[] }) => {
  const { t } = useTranslation();
  const { photosEnabled, offline, isMobile } = useSurmaiContext();
  const [dismissed, setDismissed] = useState(tripsWithoutPhotos);

  const recent = trips.filter((trip) => {
    const phase = tripPhase(trip);
    return trip.canUpdate && phase.phase === 'past' && phase.daysAgo <= DAYS_AFTER && !dismissed.includes(trip.id);
  });
  const ids = recent.map((trip) => trip.id);
  const { data: withAlbums } = useQuery({
    queryKey: ['tripsWithAlbums', ids],
    queryFn: () => listTripsWithAlbums(ids),
    enabled: !!photosEnabled && !offline && ids.length > 0,
  });

  // One at a time, starting with the last trip
  const trip = withAlbums && recent.find(({ id }) => !withAlbums.includes(id));
  if (!trip || !photosEnabled || offline) return null;

  return (
    <section className={classes.panel} aria-labelledby="add-photos-title">
      <header className={classes.panelHead}>
        <h2 id="add-photos-title" className={classes.panelTitle}>
          {t('back_from_trip', 'Back from {{name}}?', { name: trip.name })}
        </h2>
      </header>
      <div className={classes.panelRow}>
        <div className={classes.rowText}>
          <Text size="sm">
            {t('add_photos_desc', 'Add the album from Immich, and its photos show on the days of the trip.')}
          </Text>
          <Group gap="xs" mt="xs">
            <Button size="compact-sm" onClick={() => openPhotoAlbums({ trip, t, isMobile })}>
              {t('add_photos', 'Add your photos')}
            </Button>
            <Button
              size="compact-sm"
              variant="subtle"
              onClick={() => {
                setTripWithoutPhotos(trip.id);
                setDismissed(tripsWithoutPhotos());
              }}
            >
              {t('add_photos_not', 'Not for this trip')}
            </Button>
          </Group>
        </div>
      </div>
    </section>
  );
};
