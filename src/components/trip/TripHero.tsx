import { Group, Text, Title } from '@mantine/core';

import classes from '@src/components/trip/TripHero.module.css';
import { getAttachmentUrl } from '@src/lib/api';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

/** The band at the top of a trip: its name, dates and where it stands. */
export const TripHero = ({ trip }: { trip: Trip }) => {
  const phaseLabel = useTripPhaseLabel();
  const destinations = (trip.destinations || []).map((destination) =>
    [destination.name, destination.countryName].filter(Boolean).join(', ')
  );
  const cover = trip.coverImage ? getAttachmentUrl(trip, trip.coverImage, { thumb: '1200x500' }) : undefined;

  return (
    <header
      className={`${classes.hero} ${cover ? classes.withCover : ''}`}
      style={cover ? { backgroundImage: `url("${cover}")` } : undefined}
    >
      <div className={classes.content}>
        <Text className={classes.eyebrow} component="div">
          {[phaseLabel(trip), destinations.slice(0, 3).join(' · ')].filter(Boolean).join(' · ')}
        </Text>
        <Title order={1} className={classes.name}>
          {trip.name}
        </Title>
        <Group gap={8} wrap="wrap">
          <Text size="sm" fw={500} className="surmai-numbers">
            {formatTripDates(trip)}
          </Text>
          {trip.description && (
            <Text size="sm" opacity={0.85} lineClamp={1} visibleFrom="sm">
              {trip.description}
            </Text>
          )}
        </Group>
      </div>
    </header>
  );
};
