import {
  Anchor,
  Box,
  Button,
  Card,
  Container,
  Divider,
  Group,
  LoadingOverlay,
  Scroller,
  SimpleGrid,
  Stack,
  Text,
  Title
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import L from 'leaflet';
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, Marker, Popup } from 'react-leaflet';
import { Link, useSearchParams } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer';
import { Header } from '@src/components/nav/Header';
import { formatCost } from '@src/components/trip/expenses/helper';
import { listAllTrips } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle';
import classes from '@src/pages/TravelBoard/TravelBoard.module.css';
import { useTravelBoardStatistics } from '@src/pages/TravelBoard/useTravelBoardStatistics';


import type { Trip } from '@src/types/trips';

// Fix for default marker icons in Leaflet with Webpack/Vite

const DefaultIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

L.Marker.prototype.options.icon = DefaultIcon;

// One figure in the strip at the top of the board
const StatsCard = ({ title, value, note }: { title: string; value: string | number; note?: string }) => (
  <Stack gap={0} className={classes.stat}>
    <Text size="xs" c="dimmed" fw={700} tt="uppercase">
      {title}
    </Text>
    <Text size="xl" fw={750} className="surmai-numbers">
      {value}
    </Text>
    {note && (
      <Text size="xs" c="dimmed" mt={4}>
        {note}
      </Text>
    )}
  </Stack>
);

const TravelBoard = () => {
  const { t } = useTranslation();
  usePageTitle(t('travel_board', 'Travel Board'));
  const [searchParams, setSearchParams] = useSearchParams();
  const currentYear = dayjs().year().toString();
  const selectedYear = searchParams.get('year') || currentYear;

  const setSelectedYear = (year: string) => {
    setSearchParams((prev) => {
      prev.set('year', year);
      return prev;
    });
  };

  const { data: allTrips } = useQuery<Trip[]>({
    queryKey: ['all_trips_meta'],
    queryFn: () => listAllTrips(),
  });

  const years = useMemo(() => {
    if (!allTrips) return [currentYear];
    const tripYears = allTrips.map((trip) => dayjs(trip.startDate).year().toString());
    return Array.from(new Set([currentYear, ...tripYears])).sort((a, b) => b.localeCompare(a));
  }, [allTrips, currentYear]);

  const { stats: filteredData, isLoading } = useTravelBoardStatistics(selectedYear);

  const formatDuration = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours > 0) {
      return `${hours}h ${mins}m`;
    }
    return `${mins}m`;
  };

  return (
    <Container py="sm" size="xl">
      <Header>
        <Group justify="space-between">
          <Text size="md" fw={650}>{t('travel_board', 'Travel Board')}</Text>
        </Group>
      </Header>

      <Box pos="relative">
        <LoadingOverlay visible={isLoading} overlayProps={{ radius: 'sm', blur: 2 }} />

        <Scroller draggable mb="sm">
          <Group gap={4} wrap="nowrap" role="group" aria-label={t('year', 'Year')}>
            {years.map((year) => (
              <Button
                key={year}
                variant={selectedYear === year ? 'light' : 'subtle'}
                size="compact-sm"
                aria-pressed={selectedYear === year}
                onClick={() => setSelectedYear(year)}
              >
                {year}
              </Button>
            ))}
          </Group>
        </Scroller>

        {filteredData && (
          <Stack gap="md">
            <SimpleGrid cols={{ base: 2, md: 4 }} spacing={0} className={classes.strip}>
              <StatsCard title={t('trips', 'Trips')} value={filteredData.totalTrips} />
              <StatsCard title={t('destinations', 'Destinations')} value={filteredData.totalDestinations} />
              <StatsCard title={t('days', 'Days')} value={filteredData.totalDays} />
              <StatsCard
                title={t('cost', 'Cost')}
                value={`${formatCost({ value: filteredData.totalExpenseAmount, currency: filteredData.userCurrency })}`}
                note={
                  [
                    filteredData.isDefaultCurrency
                      ? t('default_currency_note', 'Showing in USD (default) because no currency is set in your profile.')
                      : '',
                    filteredData.missingRates.length > 0
                      ? t(
                          'expenses_missing_rates',
                          'There is no exchange rate for {{currencies}}, so expenses in it are left out of the totals in {{currency}}.',
                          { currencies: filteredData.missingRates.join(', '), currency: filteredData.userCurrency }
                        )
                      : '',
                    filteredData.pendingExpenseChanges > 0
                      ? t(
                          'expenses_totals_pending',
                          "These totals are from your server and don't include {{count}} expense changes saved on this device. They update once the changes are synced.",
                          { count: filteredData.pendingExpenseChanges }
                        )
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              />
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, md: 2 }}>
              <Card withBorder radius="md" p="md">
                <Title order={4} mb="md">
                  {t('transportation_stats', 'Transportation Stats')}
                </Title>
                <Divider mb="sm" />
                <Stack gap="xs">
                  {Object.entries(filteredData.transCounts).map(([type, count]) => (
                    <Group key={type} justify="space-between">
                      <Text size="sm" tt="capitalize">
                        {t(`transportation_${type}`, type.replace('_', ' '))}
                      </Text>
                      <Group gap="xl">
                        <Text size="sm" fw={500}>
                          {count} {t('trips', 'Trips')}
                        </Text>
                        <Stack align="flex-end" gap={0}>
                          <Text size="sm" c="dimmed">
                            {formatDuration(filteredData.transTimeByMode[type] || 0)}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {t('avg', 'Avg.')}:{' '}
                            {formatDuration(Math.round((filteredData.transTimeByMode[type] || 0) / count))}
                          </Text>
                        </Stack>
                      </Group>
                    </Group>
                  ))}
                  {Object.keys(filteredData.transCounts).length === 0 && (
                    <Text size="sm" c="dimmed" ta="center" py="sm">
                      {t('no_data', 'No data')}
                    </Text>
                  )}
                </Stack>
                <Divider my="sm" />
                <Group justify="space-between">
                  <Text size="sm">{t('total_travel_time', 'Total Travel Time')}</Text>
                  <Text size="sm">{formatDuration(filteredData.totalTransTimeMinutes)}</Text>
                </Group>
              </Card>

              <Card withBorder radius="md" p="md">
                <Title order={4} mb="md">
                  {t('lodging_stats', 'Lodging Stats')}
                </Title>
                <Divider mb="sm" />
                {filteredData.totalLodgings > 0 ? (
                  <Stack gap="xs">
                    {Object.entries(filteredData.lodgingCountsByType)
                      .sort((a, b) => b[1] - a[1])
                      .map(([type, count]) => {
                        const nights = filteredData.lodgingNightsByType[type] || 0;
                        const avgNights = count > 0 ? (nights / count).toFixed(1) : '0';
                        return (
                          <Group key={type} justify="space-between">
                            <Text size="sm" tt="capitalize">
                              {t(`lodging_${type}`, type.replace('_', ' '))}
                            </Text>
                            <Group gap="md">
                              <Text size="sm" fw={500}>
                                {count} {t('stays', 'stays')}
                              </Text>
                              <Text size="xs" c="dimmed">
                                {t('avg', 'Avg.')}: {avgNights} {t('nights', 'nights')}
                              </Text>
                            </Group>
                          </Group>
                        );
                      })}
                    <Divider />
                    <Group justify="space-between">
                      <Text size="sm">{t('total_nights', 'Total Nights')}</Text>
                      <Text fw={500}>{filteredData.totalNights}</Text>
                    </Group>
                  </Stack>
                ) : (
                  <Text size="sm" c="dimmed" ta="center" py="sm">
                    {t('no_data', 'No data')}
                  </Text>
                )}
              </Card>

              <Card withBorder radius="md" p="md">
                <Title order={4} mb="md">
                  {t('activity_stats', 'Activity Stats')}
                </Title>
                <Divider mb="sm" />
                {filteredData.totalActivities > 0 ? (
                  <Stack gap="sm">
                    <Group justify="space-between">
                      <Text size="sm">{t('total_activities', 'Total Activities')}</Text>
                      <Text fw={500}>{filteredData.totalActivities}</Text>
                    </Group>
                    <Group justify="space-between">
                      <Text size="sm">{t('avg_activities_per_trip', 'Avg. Activities per Trip')}</Text>
                      <Text fw={500}>{filteredData.avgActivitiesPerTrip.toFixed(1)}</Text>
                    </Group>
                  </Stack>
                ) : (
                  <Text size="sm" c="dimmed" ta="center" py="sm">
                    {t('no_data', 'No data')}
                  </Text>
                )}
              </Card>

              <Card withBorder radius="md" p="md">
                <Title order={4} mb="md">
                  {t('expense_stats', 'Expense Stats')}
                </Title>
                <Divider mb="sm" />
                {filteredData.numCurrencies > 0 ? (
                  <Stack gap="xs">
                    <Group justify="space-between">
                      <Text size="sm">{t('currencies_used', 'Currencies Used')}</Text>
                      <Text fw={500}>{filteredData.numCurrencies}</Text>
                    </Group>
                    <Divider my="xs" label={t('totals_per_currency', 'Totals per Currency')} labelPosition="center" />
                    {Object.entries(filteredData.totalsByCurrency)
                      .sort((a, b) => b[1] - a[1])
                      .map(([currency, amount]) => (
                        <Group key={currency} justify="space-between">
                          <Text size="sm">{currency}</Text>
                          <Text size="sm" fw={500}>
                            {formatCost({ value: Number(amount), currency: currency })}
                          </Text>
                        </Group>
                      ))}
                  </Stack>
                ) : (
                  <Text size="sm" c="dimmed" ta="center" py="sm">
                    {t('no_data', 'No data')}
                  </Text>
                )}
              </Card>
            </SimpleGrid>

            <Card withBorder radius="md" p="0" style={{ height: '320px', overflow: 'hidden' }}>
              <MapContainer center={[20, 0]} zoom={2} scrollWheelZoom={true} style={{ height: '100%', width: '100%' }}>
                <SurmaiTileLayer />
                {filteredData.markers.map(({ place, tripId, tripName }) => (
                  <Marker key={place.id} position={[parseFloat(place.latitude!), parseFloat(place.longitude!)]}>
                    <Popup>
                      <Stack gap={0}>
                        <Text component={'div'} size="sm">
                          {place.name}
                          <Text component={'div'} size="xs" c="dimmed">
                            {place.stateName}, {place.countryName}
                          </Text>
                        </Text>

                        <Anchor component={Link} to={`/trips/${tripId}`} target="_blank" size="xs">
                          {tripName}
                        </Anchor>
                      </Stack>
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </Card>
          </Stack>
        )}
      </Box>
    </Container>
  );
};
export default TravelBoard;
