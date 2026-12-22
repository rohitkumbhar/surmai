import { Badge, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { TripOfflineStatus } from '@src/components/offline/TripOfflineStatus.tsx';
import { TripActions } from '@src/components/trip/TripActions.tsx';
import classes from '@src/components/trip/TripBand.module.css';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { tripSwatch } from '@src/lib/tripCover.ts';
import { formatTripDates, tripDays, tripPhase } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

/**
 * The top of a trip: a swatch of its cover, its name, dates, where it stands,
 * whether it is on this device, and its actions, in one band.
 */
export const TripBand = ({ trip, refetch }: { trip: Trip; refetch: () => void }) => {
  const { t } = useTranslation();
  const phaseLabel = useTripPhaseLabel();
  const phase = tripPhase(trip);
  const nights = Math.max(tripDays(trip).length - 1, 0);
  const destinations = (trip.destinations || []).map((destination) =>
    [destination.name, destination.countryName].filter(Boolean).join(', ')
  );

  return (
    <header className={classes.band}>
      <div className={classes.swatch} style={{ background: tripSwatch(trip, '200x200') }} aria-hidden />
      <div className={classes.text}>
        <div className={classes.titleLine}>
          <Title order={1} className={classes.name}>
            {trip.name}
          </Title>
          <Badge
            variant="light"
            color={phase.phase === 'underway' ? 'green' : phase.phase === 'past' ? 'gray' : undefined}
          >
            {phaseLabel(trip)}
          </Badge>
        </div>
        <Text size="xs" c="dimmed" className="surmai-numbers">
          {[
            formatTripDates(trip),
            nights > 0 ? t('trip_nights', '{{count}} nights', { count: nights }) : undefined,
            destinations.slice(0, 4).join(' · '),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <TripOfflineStatus tripId={trip.id} inline />
      </div>
      <div className={classes.actions}>
        <TripActions trip={trip} refetch={refetch} />
      </div>
    </header>
  );
};
