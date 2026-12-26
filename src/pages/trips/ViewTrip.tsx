import { Container, Group, LoadingOverlay, Tabs, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { TripOfflineStatus } from '@src/components/offline/TripOfflineStatus.tsx';
import { TripAttachments } from '@src/components/trip/attachments/TripAttachments.tsx';
import { ExpensesPanel } from '@src/components/trip/expenses/ExpensesPanel.tsx';
import { defaultCurrency } from '@src/components/trip/expenses/helper.ts';
import { ItineraryView } from '@src/components/trip/itinerary/ItineraryView.tsx';
import { TripMap } from '@src/components/trip/map/TripMap.tsx';
import { NotesTab } from '@src/components/trip/notes/NotesTab.tsx';
import { OrganizationTab } from '@src/components/trip/OrganizationTab.tsx';
import { TripBand } from '@src/components/trip/TripBand.tsx';
import { TabsList } from '@src/components/util/TabsList.tsx';
import {
  getTrip,
  getTripAttachments,
  listActivities,
  listExpenses,
  listLodgings,
  listTransportations,
  listTripTravellerProfiles,
} from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';
import { formatDate } from '@src/lib/time.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type {
  Activity,
  Attachment,
  Expense,
  Lodging,
  Transportation,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';

import '@src/pages/trips/ViewTrip.module.css';

export const ViewTrip = () => {
  const [docTitle, setDocTitle] = useState<string>();

  const { offline, placesExplorerEnabled } = useSurmaiContext();
  const { user } = useCurrentUser();
  const { tripId } = useParams();
  const { t, i18n } = useTranslation();
  usePageTitle(docTitle ?? t('trip_details', 'Trip Details'));
  const {
    isPending,
    data: liveTrip,
    dataUpdatedAt: tripUpdatedAt,
    error,
    refetch: refetchTrip,
  } = useQuery<Trip>({
    queryKey: ['trip', tripId],
    queryFn: () => getTrip(tripId || ''),
  });

  const {
    data: tripAttachments,
    refetch: refetchAttachments,
    isPending: attachmentsPending,
    dataUpdatedAt: attachmentsUpdatedAt,
  } = useQuery<Attachment[]>({
    queryKey: ['getTripAttachments', tripId],
    queryFn: () => getTripAttachments(tripId || ''),
  });

  const {
    data: expenses,
    isPending: expensesPending,
    refetch: refetchExpenses,
    dataUpdatedAt: expensesUpdatedAt,
  } = useQuery<Expense[]>({
    queryKey: ['listExpenses', tripId],
    queryFn: () => listExpenses(tripId || ''),
  });

  // Offline, changes to bookings, expenses and notes wait on this device, and
  // actions that need the server say so themselves
  const trip = liveTrip;

  // Refresh the saved copy whenever the data on screen was fetched again
  useEffect(() => {
    if (!offline && tripId && tripUpdatedAt) {
      saveTrip(tripId).catch((err) => console.log('Could not save trip for offline use', err));
    }
  }, [offline, tripId, tripUpdatedAt, attachmentsUpdatedAt, expensesUpdatedAt]);

  // Bookings show and edit their expense from here, so a cost saved without a
  // currency gets the one the totals take it to be in
  const currency = defaultCurrency(trip, user);
  const expenseMap = useMemo(() => {
    const map = new Map<string, Expense>();
    expenses?.forEach((expense) => {
      const { cost } = expense;
      map.set(expense.id, cost && !cost.currency ? { ...expense, cost: { ...cost, currency } } : expense);
    });
    return map;
  }, [expenses, currency]);

  const { data: tripTravellers = [] } = useQuery<TravellerProfile[]>({
    queryKey: ['listTripTravellerProfiles', tripId],
    queryFn: () => listTripTravellerProfiles(trip?.travellers || []),
    enabled: !!trip,
  });

  // The same lists the Organization tab reads, so the counts cost nothing extra
  const { data: transportations } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId || ''),
  });
  const { data: lodgings } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', tripId],
    queryFn: () => listLodgings(tripId || ''),
  });
  const { data: activities } = useQuery<Activity[]>({
    queryKey: ['listActivities', tripId],
    queryFn: () => listActivities(tripId || ''),
  });
  const entryCount =
    transportations && lodgings && activities
      ? transportations.length + lodgings.length + activities.length
      : undefined;

  const tabs = [
    { key: 'organization', value: t('organization', 'Organization'), count: entryCount },
    {
      key: 'itinerary',
      value: t('itinerary', 'Itinerary'),
      count: trip ? t('trip_days_count', '{{count}} days', { count: tripDays(trip).length }) : undefined,
    },
    // Hidden except where the destination explorer is already on. The two are to become one map: this tab shows
    // the plan, the explorer shows the same plan with things to do around it. Neither has been in a release, so
    // people should not get used to two maps first. The explorer also still waits for a public Overpass server
    // that is often too busy; Gazetteer, on the feature/gazetteer branch, replaces that. Show the tab to everyone
    // again, and the explorer's section in Settings.tsx, once both are done.
    ...(placesExplorerEnabled ? [{ key: 'map', value: t('trip_map', 'Map') }] : []),
    { key: 'attachments', value: t('attachments', 'Attachments'), count: tripAttachments?.length },
    { key: 'expenses', value: t('expenses', 'Expenses'), count: expenses?.length },
    { key: 'notes', value: t('notes', 'Notes') },
  ];

  const { hash } = useLocation();
  const navigate = useNavigate();
  const fragment = hash.slice(1);
  const activeTab = tabs.some((tab) => tab.key === fragment) ? fragment : tabs[0].key;
  const setActiveTab = (tab: string) => navigate({ hash: tab }, { replace: true });

  // The number keys switch tabs
  useShortcuts(Object.fromEntries(tabs.map((tab, index) => [String(index + 1), () => setActiveTab(tab.key)])), !!trip);

  useEffect(() => {
    if (trip) {
      setDocTitle(trip.name);
    }
  }, [trip]);

  if (isPending || attachmentsPending || expensesPending) {
    return <LoadingOverlay visible={true} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />;
  }

  if (!trip) {
    if (error instanceof NotSavedError) {
      return (
        <Container py={'sm'} size="xl" px={0}>
          <TripOfflineStatus tripId={tripId || ''} />
        </Container>
      );
    }
    throw error;
  }

  const singleDay = dayjs(trip.endDate).startOf('day').isSame(trip.startDate);

  return (
    <Container py={'sm'} size="xl" px={0}>
      <Header>
        <Group wrap="nowrap">
          <Text size={'md'} fw={650} lineClamp={1}>
            {trip?.name}
          </Text>
          <Text size={'sm'} visibleFrom={'sm'} c={'dimmed'}>
            {singleDay
              ? `${formatDate(i18n.language, trip.startDate)}`
              : `${formatDate(i18n.language, trip.startDate)} - ${formatDate(i18n.language, trip.endDate)}`}
          </Text>
        </Group>
      </Header>

      <TripBand
        trip={trip}
        refetch={async () => {
          await refetchTrip();
          await refetchAttachments();
          await refetchExpenses();
        }}
      />
      <TripOfflineStatus tripId={trip.id} banner />

      <Tabs value={activeTab} onChange={(tabValue) => setActiveTab(tabValue || 'organization')} keepMounted={false}>
        <TabsList tabs={tabs} />
        <Tabs.Panel value="organization">
          <OrganizationTab
            trip={trip}
            tripAttachments={tripAttachments || []}
            expenseMap={expenseMap}
            tripTravellers={tripTravellers}
            refetchTrip={async () => {
              await refetchTrip();
              await refetchAttachments();
              await refetchExpenses();
            }}
          />
        </Tabs.Panel>
        <Tabs.Panel value="itinerary">
          <ItineraryView trip={trip} tripTravellers={tripTravellers} />
        </Tabs.Panel>
        {placesExplorerEnabled && (
          <Tabs.Panel value="map">
            <TripMap trip={trip} />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="attachments">
          <TripAttachments
            trip={trip}
            tripAttachments={tripAttachments}
            refetchTrip={async () => {
              await refetchTrip();
              await refetchAttachments();
              await refetchExpenses();
            }}
          />
        </Tabs.Panel>
        <Tabs.Panel value="expenses">
          <ExpensesPanel trip={trip} tripAttachments={tripAttachments} tripTravellers={tripTravellers} />
        </Tabs.Panel>
        <Tabs.Panel value="notes">
          <NotesTab refetch={refetchTrip} trip={trip} tripTravellers={tripTravellers} />
        </Tabs.Panel>
      </Tabs>
    </Container>
  );
};
