import { Text, Title } from '@mantine/core';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/home/Home.module.css';
import { Countdown } from '@src/components/home/UpNextCard.tsx';
import { getAttachmentUrl } from '@src/lib/api';
import { formatTripDates, tripDays } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

/**
 * The next trip itself, for when nothing in it is booked yet or the first
 * booking is still beyond what the home page looks at.
 */
export const NextTripCard = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const cover = trip.coverImage ? getAttachmentUrl(trip, trip.coverImage, { thumb: '1200x500' }) : undefined;
  const destinations = (trip.destinations || []).map((destination) =>
    [destination.name, destination.countryName].filter(Boolean).join(', ')
  );
  const nights = Math.max(tripDays(trip).length - 1, 0);

  return (
    <Link
      to={`/trips/${trip.id}`}
      className={`${classes.hero} ${cover ? classes.heroCover : ''}`}
      style={cover ? { backgroundImage: `url("${cover}")` } : undefined}
      aria-label={`${t('next_trip', 'Next trip')}: ${trip.name}`}
    >
      <div className={classes.heroContent}>
        <Text className={classes.heroEyebrow} component="div">
          {[t('next_trip', 'Next trip'), destinations.slice(0, 3).join(' · ')].filter(Boolean).join(' · ')}
        </Text>
        <Title order={2} className={classes.heroTitle}>
          {trip.name}
        </Title>
        <Countdown to={dayjs(trip.startDate)} daysOnly />
        <div className={`${classes.heroMeta} surmai-numbers`}>
          <span>{formatTripDates(trip)}</span>
          {nights > 0 && <span>{t('trip_nights', '{{count}} nights', { count: nights })}</span>}
        </div>
      </div>
    </Link>
  );
};
