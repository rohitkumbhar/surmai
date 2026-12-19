import { Container, Group, LoadingOverlay, Tabs, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { TripOfflineStatus } from '@src/components/offline/TripOfflineStatus.tsx';
import { TripAttachments } from '@src/components/trip/attachments/TripAttachments.tsx';
import { ExpensesPanel } from '@src/components/trip/expenses/ExpensesPanel.tsx';
import { ItineraryView } from '@src/components/trip/itinerary/ItineraryView.tsx';
import { TripMap } from '@src/components/trip/map/TripMap.tsx';
import { TripNotes } from '@src/components/trip/notes/TripNotes.tsx';
import { OrganizationTab } from '@src/components/trip/OrganizationTab.tsx';
import { TripHero } from '@src/components/trip/TripHero.tsx';
import { TabsList } from '@src/components/util/TabsList.tsx';
import { getTrip, getTripAttachments, listExpenses, listTripTravellerProfiles } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';
import { formatDate } from '@src/lib/time.ts';

import type { Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

import '@src/pages/trips/ViewTrip.module.css';

export const ViewTrip = () => {
  const [docTitle, setDocTitle] = useState('Trip Details');
  usePageTitle(docTitle);

  const { offline } = useSurmaiContext();
  const { tripId } = useParams();
  const { t, i18n } = useTranslation();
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

  const expenseMap = useMemo(() => {
    const map = new Map<string, Expense>();
    expenses?.forEach((expense) => {
      map.set(expense.id, expense);
    });
    return map;
  }, [expenses]);

  const { data: tripTravellers = [] } = useQuery<TravellerProfile[]>({
    queryKey: ['listTripTravellerProfiles', tripId],
    queryFn: () => listTripTravellerProfiles(trip?.travellers || []),
    enabled: !!trip,
  });

  const tabs = [
    {
      key: 'organization',
      value: t('organization', 'Organization'),
    },

    {
      key: 'itinerary',
      value: t('itinerary', 'Itinerary'),
    },
    {
      key: 'map',
      value: t('trip_map', 'Map'),
    },
    {
      key: 'attachments',
      value: t('attachments', 'Attachments'),
    },
    {
      key: 'expenses',
      value: t('expenses', 'Expenses'),
    },
    {
      key: 'notes',
      value: t('notes', 'Notes'),
    },
  ];

  const { hash } = useLocation();
  const navigate = useNavigate();
  const fragment = hash.slice(1);
  const activeTab = tabs.some((tab) => tab.key === fragment) ? fragment : tabs[0].key;
  const setActiveTab = (tab: string) => navigate({ hash: tab }, { replace: true });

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

      <TripHero trip={trip} />
      <TripOfflineStatus tripId={trip.id} />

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
        <Tabs.Panel value="map">
          <TripMap trip={trip} />
        </Tabs.Panel>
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
          <TripNotes refetch={refetchTrip} trip={trip} />
        </Tabs.Panel>
      </Tabs>
    </Container>
  );
};
