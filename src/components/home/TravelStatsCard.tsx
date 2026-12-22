import { Anchor, Card, Group, SimpleGrid, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/home/Home.module.css';
import { listTransportationsByYear, listTripsByYear } from '@src/lib/api';
import { tripPhase } from '@src/lib/tripPhase.ts';

import type { Transportation, Trip } from '@src/types/trips.ts';

/** This year's travel at a glance, with the full picture on the travel board. */
export const TravelStatsCard = () => {
  const { t } = useTranslation();
  const year = String(dayjs().year());

  // The same keys as the travel board, which reads the same lists
  const { data: trips } = useQuery<Trip[]>({ queryKey: ['trips', year], queryFn: () => listTripsByYear(year) });
  const { data: transportations } = useQuery<Transportation[]>({
    queryKey: ['transportations', year],
    queryFn: () => listTransportationsByYear(year),
  });

  if (!trips || trips.length === 0) {
    return null;
  }

  const countries = new Set(
    trips.flatMap((trip) => (trip.destinations || []).map((d) => d.countryName || d.name)).filter(Boolean)
  );
  const days = trips.reduce((total, trip) => total + tripPhase(trip).totalDays, 0);
  const flights = transportations?.filter((entry) => entry.type === 'flight').length;

  const stats = [
    { value: trips.length, label: t('stat_trips', 'trips') },
    { value: days, label: t('stat_days_away', 'days away') },
    { value: countries.size, label: t('stat_countries', 'countries') },
    ...(flights !== undefined ? [{ value: flights, label: t('stat_flights', 'flights') }] : []),
  ];

  return (
    <Card withBorder component="section" aria-label={t('year_in_travel', 'Your {{year}} in travel', { year })}>
      <Group justify="space-between" mb="xs" wrap="nowrap">
        <Text className={classes.cardTitle}>{t('year_in_travel', 'Your {{year}} in travel', { year })}</Text>
        <Anchor component={Link} to={`/travel-board?year=${year}`} size="sm" fw={600} className={classes.cardLink}>
          {t('travel_board', 'Travel Board')} →
        </Anchor>
      </Group>
      <SimpleGrid cols={4} spacing="xs" className="surmai-numbers">
        {stats.map((stat) => (
          <div className={classes.stat} key={stat.label}>
            <b>{stat.value}</b>
            <Text size="xs" c="dimmed">
              {stat.label}
            </Text>
          </div>
        ))}
      </SimpleGrid>
    </Card>
  );
};
