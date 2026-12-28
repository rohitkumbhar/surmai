import { Box, Button, Group, Text, Title } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { BackFromTripCard } from '@src/components/home/BackFromTripCard.tsx';
import { BeforeYouGoCard } from '@src/components/home/BeforeYouGoCard.tsx';
import { DestinationsCard } from '@src/components/home/DestinationsCard.tsx';
import { GetSetUpCard } from '@src/components/home/GetSetUpCard.tsx';
import classes from '@src/components/home/Home.module.css';
import { InvitationsCard } from '@src/components/home/InvitationsCard.tsx';
import { TravelStatsCard } from '@src/components/home/TravelStatsCard.tsx';
import { TripNowCard } from '@src/components/home/TripNowCard.tsx';
import { TripPlanCard } from '@src/components/home/TripPlanCard.tsx';
import { TripsTable } from '@src/components/home/TripsTable.tsx';
import { UpNextCard } from '@src/components/home/UpNextCard.tsx';
import { useHomeData } from '@src/components/home/useHomeData.ts';
import { YearStrip } from '@src/components/home/YearStrip.tsx';
import { Header } from '@src/components/nav/Header.tsx';
import { ImportTripAction } from '@src/components/trip/ImportTripAction.tsx';
import { nextEvent, tripTodos } from '@src/lib/agenda.ts';
import { getMyTravellerProfile, listInvitations, listTripTravellerProfiles } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { useSavedTripIds } from '@src/lib/offline/savedData.ts';

import type { Invitation } from '@src/types/invitations.ts';
import type { TravellerProfile } from '@src/types/trips.ts';

// Only shown without upcoming trips, and it brings the date picker and the
// place search with it, so it loads when needed rather than with the app
const PlanTripInline = lazy(() =>
  import('@src/components/home/PlanTripInline.tsx').then((module) => ({ default: module.PlanTripInline }))
);

// Past trips start folded to a few rows
const RECENT_TRIPS = 4;
// Up next counts down to the next booking once it is this close
const UP_NEXT_DAYS = 14;

// What decides whether there is anything for the side column
const SIDE_QUERIES = [
  'upcoming_trips',
  'past_trips',
  'listInvitations',
  'my_traveller_profile',
  'trips',
  'tripsWithAlbums',
];

const greetingKey = () => {
  const hour = dayjs().hour();
  if (hour < 5) return ['greeting_evening', 'Good evening'];
  if (hour < 12) return ['greeting_morning', 'Good morning'];
  if (hour < 18) return ['greeting_afternoon', 'Good afternoon'];
  return ['greeting_evening', 'Good evening'];
};

/**
 * The home page: what happens next, the plan for the next trip with a button
 * for each gap, and the trips themselves. With no trips at all it starts one
 * in place.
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

  const { data: myProfile, isPending: myProfilePending } = useQuery({
    queryKey: ['my_traveller_profile', user?.email],
    queryFn: () => getMyTravellerProfile(user!.email),
    enabled: !!user?.email && !offline,
  });
  const hasOwnProfile = offline || myProfilePending ? undefined : !!myProfile;

  const nextTripEntries = entries.find((entry) => entry.trip.id === nextTrip?.id);
  // Until the bookings are in, a missing booking and one not loaded yet look alike
  const nextTripLoaded =
    !!nextTripEntries?.transportations && !!nextTripEntries.lodgings && !!nextTripEntries.activities;
  const { data: nextTripTravellers } = useQuery<TravellerProfile[]>({
    queryKey: ['listTripTravellerProfiles', nextTrip?.id, nextTrip?.travellers],
    queryFn: () => listTripTravellerProfiles(nextTrip?.travellers || []),
    enabled: !!nextTrip && (nextTrip.travellers?.length || 0) > 0,
  });

  const notSaved = upcoming.error instanceof NotSavedError;
  if (upcoming.error && !upcoming.data && !notSaved) {
    throw upcoming.error;
  }

  const refetchTrips = async () => {
    await upcoming.refetch();
    await past.refetch();
  };

  const upNext = nextEvent(agenda);
  const upNextSoon = upNext && upNext.at.diff(dayjs(), 'day') <= UP_NEXT_DAYS;
  const upcomingTrips = upcoming.data || [];
  const pastTrips = past.data || [];
  const shownPast = showAllPast ? pastTrips : pastTrips.slice(0, RECENT_TRIPS);
  const tripCount = upcomingTrips.length + pastTrips.length;
  const loaded = !!upcoming.data && !!past.data;
  const sideLoading =
    useIsFetching({
      predicate: ({ queryKey, state }) => state.status === 'pending' && SIDE_QUERIES.includes(String(queryKey[0])),
    }) > 0;
  const [greetingId, greetingDefault] = greetingKey();
  const firstName = user?.name?.split(' ')[0];

  const summary = underway[0]
    ? `${underway[0].name} · ${phaseLabel(underway[0])}`
    : nextTrip
      ? `${nextTrip.name} · ${phaseLabel(nextTrip)}`
      : t('home_no_trip_planned', 'No trip planned yet');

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
          <Button disabled={offline} onClick={() => navigate('/trips/create')} leftSection={<IconPlus size={16} />}>
            {t('start_new_trip', 'New Trip')}
          </Button>
        </Group>
      </Group>

      {notSaved && <Text mb="md">{t('offline_no_trips', 'Your trips are not saved on this device yet.')}</Text>}

      <div
        className={classes.layout}
        data-side-loading={upcoming.isLoading || past.isLoading || sideLoading || undefined}
      >
        <div className={classes.next}>
          {upNext && (underway.length > 0 || upNextSoon) && <UpNextCard event={upNext} />}
          {underway.map((trip) => {
            const tripEntries = entries.find((entry) => entry.trip.id === trip.id);
            return tripEntries && <TripNowCard key={trip.id} entries={tripEntries} agenda={agenda} />;
          })}
          {nextTrip && underway.length === 0 && (
            <TripPlanCard
              trip={nextTrip}
              entries={nextTripEntries}
              travellers={nextTripTravellers}
              hasOwnProfile={hasOwnProfile !== false}
              refetch={refetchTrips}
            />
          )}
          {loaded && upcomingTrips.length === 0 && !offline && (
            <Suspense fallback={null}>
              <PlanTripInline />
            </Suspense>
          )}
          {loaded && tripCount > 0 && <YearStrip trips={[...upcomingTrips, ...pastTrips]} />}
        </div>

        <div className={classes.side}>
          {invitations.length > 0 && <InvitationsCard invitations={invitations} />}
          <BackFromTripCard trips={pastTrips} />
          {nextTrip && underway.length > 0 && nextTripLoaded && nextTripEntries && (
            <BeforeYouGoCard trip={nextTrip} todos={tripTodos(nextTripEntries, nextTripTravellers)} />
          )}
          {nextTrip && underway.length === 0 && <DestinationsCard trip={nextTrip} />}
          {loaded && tripCount <= 1 && <GetSetUpCard hasOwnProfile={hasOwnProfile} />}
          <TravelStatsCard />
        </div>

        <div className={classes.trips}>
          <TripsTable
            id="upcoming-trips"
            title={t('upcoming_trips', 'Upcoming Trips')}
            description={t('upcoming_trips_under', 'All future trips ordered by start date')}
            trips={upcomingTrips}
            pending={upcoming.isPending}
            entries={entries}
            savedTripIds={savedTripIds}
            emptyText={t('upcoming_trip_no_content', 'No upcoming trips.')}
          />
        </div>

        <div className={classes.recent}>
          <TripsTable
            id="past-trips"
            title={t('past_trips', 'Past Trips')}
            description={t('past_trips_under', 'In the last 12 months')}
            trips={shownPast}
            pending={past.isPending}
            savedTripIds={savedTripIds}
            emptyText={t('past_trip_no_content', 'No trips in the past year.')}
            action={
              pastTrips.length > RECENT_TRIPS && (
                <Button variant="subtle" size="compact-sm" onClick={() => setShowAllPast(!showAllPast)}>
                  {showAllPast
                    ? t('show_fewer', 'Show fewer')
                    : t('show_all_count', 'Show all ({{total}})', { total: pastTrips.length })}
                </Button>
              )
            }
          />
        </div>
      </div>
    </Box>
  );
};
