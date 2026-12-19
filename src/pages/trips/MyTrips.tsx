import { Box, Button, Card, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { BeforeYouGoCard } from '@src/components/home/BeforeYouGoCard.tsx';
import classes from '@src/components/home/Home.module.css';
import { InvitationsCard } from '@src/components/home/InvitationsCard.tsx';
import { TravelStatsCard } from '@src/components/home/TravelStatsCard.tsx';
import { TripNowCard } from '@src/components/home/TripNowCard.tsx';
import { UpNextCard } from '@src/components/home/UpNextCard.tsx';
import { useHomeData } from '@src/components/home/useHomeData.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { ImportTripAction } from '@src/components/trip/ImportTripAction.tsx';
import { TripCard } from '@src/components/trip/TripCard.tsx';
import { nextEvent, tripTodos } from '@src/lib/agenda.ts';
import { listInvitations, listTripTravellerProfiles } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';
import { asReadOnly, NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { useSavedTripIds } from '@src/lib/offline/savedData.ts';

import type { Invitation } from '@src/types/invitations.ts';
import type { TravellerProfile, Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

// Past trips start folded to one row
const RECENT_TRIPS = 4;

const Section = ({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section aria-labelledby={id}>
    <Group justify="space-between" align="flex-end" mb="sm" mt={4}>
      <div>
        <Title order={2} id={id} className={classes.sectionTitle}>
          {title}
        </Title>
        {description && (
          <Text size="xs" c="dimmed">
            {description}
          </Text>
        )}
      </div>
      {action}
    </Group>
    {children}
  </section>
);

const greetingKey = () => {
  const hour = dayjs().hour();
  if (hour < 5) return ['greeting_evening', 'Good evening'];
  if (hour < 12) return ['greeting_morning', 'Good morning'];
  if (hour < 18) return ['greeting_afternoon', 'Good afternoon'];
  return ['greeting_evening', 'Good evening'];
};

/**
 * The home page: what happens next, what to sort out before the next trip,
 * and the trips themselves.
 */
export const MyTrips = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const { user } = useCurrentUser();
  const savedTripIds = useSavedTripIds();
  const phaseLabel = useTripPhaseLabel();
  const [showAllPast, setShowAllPast] = useState(false);
  usePageTitle(t('home', 'Home'));

  const { upcoming, past, entries, agenda, underway, nextTrip } = useHomeData();

  const { data: invitations = [] } = useQuery<Invitation[]>({
    queryKey: ['listInvitations'],
    queryFn: () => listInvitations(),
    enabled: !offline,
  });

  const nextTripEntries = entries.find((entry) => entry.trip.id === nextTrip?.id);
  // Until the bookings are in, a missing booking and one not loaded yet look alike
  const nextTripLoaded =
    !!nextTripEntries?.transportations && !!nextTripEntries.lodgings && !!nextTripEntries.activities;
  const { data: nextTripTravellers } = useQuery<TravellerProfile[]>({
    queryKey: ['listTripTravellerProfiles', nextTrip?.id],
    queryFn: () => listTripTravellerProfiles(nextTrip?.travellers || []),
    enabled: !!nextTrip && (nextTrip.travellers?.length || 0) > 0,
  });

  const notSaved = upcoming.error instanceof NotSavedError;
  if (upcoming.error && !upcoming.data && !notSaved) {
    throw upcoming.error;
  }

  const logError = (error: unknown) => {
    showErrorNotification({
      title: t('error', 'Error'),
      error: error,
      message: t('loading_trip_failed', 'Failed to load trip information'),
    });
  };

  const refetchTrips = async () => {
    await upcoming.refetch();
    await past.refetch();
  };

  const cards = (data: Trip[]) =>
    data.map((trip) => (
      <ErrorBoundary key={trip.id} onError={logError} fallback={<p>Uh oh!</p>}>
        <TripCard
          trip={offline ? asReadOnly(trip) : trip}
          savedOffline={savedTripIds?.has(trip.id)}
          onSave={refetchTrips}
        />
      </ErrorBoundary>
    ));

  const startTrip = (event: { preventDefault: () => void }) => {
    navigate('/trips/create');
    event.preventDefault();
  };

  const upNext = nextEvent(agenda);
  const upcomingTrips = upcoming.data || [];
  const pastTrips = past.data || [];
  const shownPast = showAllPast ? pastTrips : pastTrips.slice(0, RECENT_TRIPS);
  const [greetingId, greetingDefault] = greetingKey();
  const firstName = user?.name?.split(' ')[0];

  const summary = underway[0]
    ? `${underway[0].name} · ${phaseLabel(underway[0])}`
    : nextTrip
      ? `${nextTrip.name} · ${phaseLabel(nextTrip)}`
      : t('home_no_trip_planned', 'No trip planned yet');

  const planCard = (
    <Card withBorder className={classes.plan}>
      <Group wrap="nowrap" gap="sm">
        <div className={classes.icon}>
          <IconPlus size={18} />
        </div>
        <div className={classes.rowText}>
          <Text fw={600} size="sm">
            {upcomingTrips.length === 0
              ? t('upcoming_trip_no_content', 'No upcoming trips.')
              : t('plan_a_trip', 'Plan a trip')}
          </Text>
          <Text size="xs" c="dimmed">
            {t('plan_a_trip_desc', 'Start from the dates and where you are going')}
          </Text>
        </div>
        <Button size="compact-md" disabled={offline} onClick={startTrip}>
          {t('start_new_trip', 'New Trip')}
        </Button>
      </Group>
    </Card>
  );

  return (
    <Box>
      <Header>
        <Text size={'md'} fw={650}>
          {t('home', 'Home')}
        </Text>
      </Header>

      <Group justify="space-between" align="flex-end" className={classes.greeting} wrap="wrap">
        <div>
          <Title order={1} size="h2">
            {firstName ? `${t(greetingId, greetingDefault)}, ${firstName}` : t(greetingId, greetingDefault)}
          </Title>
          <Text c="dimmed" size="sm">
            {summary}
          </Text>
        </div>
        <Group gap="xs">
          {!offline && <ImportTripAction />}
          <Button disabled={offline} onClick={startTrip} leftSection={<IconPlus size={16} />}>
            {t('start_new_trip', 'New Trip')}
          </Button>
        </Group>
      </Group>

      {notSaved && (
        <Text mb="md">{t('offline_no_trips', 'Your trips are not saved on this device yet.')}</Text>
      )}

      <div className={classes.layout}>
        {upNext && (
          <div className={classes.next}>
            <UpNextCard event={upNext} />
          </div>
        )}

        {underway.length > 0 && (
          <Stack className={classes.now} gap="md">
            {underway.map((trip) => {
              const tripEntries = entries.find((entry) => entry.trip.id === trip.id);
              return tripEntries && <TripNowCard key={trip.id} entries={tripEntries} agenda={agenda} />;
            })}
          </Stack>
        )}

        <div className={classes.side}>
          {invitations.length > 0 && <InvitationsCard invitations={invitations} />}
          {nextTrip && nextTripLoaded && nextTripEntries && (
            <BeforeYouGoCard trip={nextTrip} todos={tripTodos(nextTripEntries, nextTripTravellers)} />
          )}
          <TravelStatsCard />
          {planCard}
        </div>

        <div className={classes.trips}>
          <Section
            id="upcoming-trips"
            title={t('upcoming_trips', 'Upcoming Trips')}
            description={t('upcoming_trips_under', 'All future trips ordered by start date')}
          >
            {upcoming.isPending && <Loader type="dots" />}
            {upcoming.data && upcomingTrips.length === 0 && (
              <Text size="sm" c="dimmed">
                {t('upcoming_trip_no_content', 'No upcoming trips.')}
              </Text>
            )}
            {upcomingTrips.length > 0 && <div className={classes.tripGrid}>{cards(upcomingTrips)}</div>}
          </Section>
        </div>

        <div className={classes.recent}>
          <Section
            id="past-trips"
            title={t('past_trips', 'Past Trips')}
            description={t('past_trips_under', 'In the last 12 months')}
            action={
              pastTrips.length > RECENT_TRIPS && (
                <Button variant="subtle" size="compact-sm" onClick={() => setShowAllPast(!showAllPast)}>
                  {showAllPast
                    ? t('show_fewer', 'Show fewer')
                    : t('show_all_count', 'Show all ({{total}})', { total: pastTrips.length })}
                </Button>
              )
            }
          >
            {past.isPending && <Loader type="dots" />}
            {past.data && pastTrips.length === 0 && (
              <Text size="sm" c="dimmed">
                {t('past_trip_no_content', 'No trips in the past year.')}
              </Text>
            )}
            {shownPast.length > 0 && <div className={classes.tripGrid}>{cards(shownPast)}</div>}
          </Section>
        </div>
      </div>
    </Box>
  );
};
