import { Button, Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/home/Home.module.css';
import { openPhotoAlbums } from '@src/components/trip/basic/tripActions.ts';
import { listTripsWithAlbums, listTripsWithMyNotes } from '@src/lib/api';
import { tripPhase } from '@src/lib/tripPhase.ts';
import { setTripWithoutPhotos, tripsWithoutPhotos } from '@src/lib/tripPhotos.ts';

import type { Trip } from '@src/types/trips.ts';

const DAYS_AFTER = 14;

/** Offers to add the photos of a trip that ended in the last two weeks, and to write about its days. */
export const BackFromTripCard = ({ trips }: { trips: Trip[] }) => {
  const { t } = useTranslation();
  const { photosEnabled, offline, isMobile } = useSurmaiContext();
  const [dismissed, setDismissed] = useState(tripsWithoutPhotos);

  const recent = trips.filter((trip) => {
    const phase = tripPhase(trip);
    return phase.phase === 'past' && phase.daysAgo <= DAYS_AFTER && !dismissed.includes(trip.id);
  });
  const ids = recent.map((trip) => trip.id);
  const askAboutPhotos = !!photosEnabled && !offline && ids.length > 0;
  const { data: withAlbums } = useQuery({
    queryKey: ['tripsWithAlbums', ids],
    queryFn: () => listTripsWithAlbums(ids),
    enabled: askAboutPhotos,
  });
  const { data: withNotes } = useQuery({
    queryKey: ['tripsWithMyNotes', ids],
    queryFn: () => listTripsWithMyNotes(ids),
    enabled: !offline && ids.length > 0,
  });
  // Both at once, rather than a button that appears next to the other
  if (offline || !withNotes || (askAboutPhotos && !withAlbums)) return null;

  const needsPhotos = (trip: Trip) => askAboutPhotos && !!trip.canUpdate && !withAlbums?.includes(trip.id);
  const needsNotes = (trip: Trip) => !withNotes.includes(trip.id);

  // One at a time, starting with the last trip
  const trip = recent.find((candidate) => needsPhotos(candidate) || needsNotes(candidate));
  if (!trip) return null;
  const photos = needsPhotos(trip);
  const notes = needsNotes(trip);

  return (
    <section className={classes.panel} aria-labelledby="back-from-trip-title">
      <header className={classes.panelHead}>
        <h2 id="back-from-trip-title" className={classes.panelTitle}>
          {t('back_from_trip', 'Back from {{name}}?', { name: trip.name })}
        </h2>
      </header>
      <div className={classes.panelRow}>
        <div className={classes.rowText}>
          {photos && (
            <Text size="sm">
              {t('add_photos_desc', 'Add the album from Immich, and its photos show on the days of the trip.')}
            </Text>
          )}
          {notes && (
            <Text size="sm">
              {t('write_notes_desc', 'Write a few words about its days while you still remember them.')}
            </Text>
          )}
          <Group gap="xs" mt="xs">
            {photos && (
              <Button size="compact-sm" onClick={() => openPhotoAlbums({ trip, t, isMobile })}>
                {t('add_photos', 'Add your photos')}
              </Button>
            )}
            {notes && (
              <Button
                size="compact-sm"
                variant={photos ? 'light' : 'filled'}
                component={Link}
                to={`/trips/${trip.id}#itinerary`}
              >
                {t('write_notes', 'Write notes')}
              </Button>
            )}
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
