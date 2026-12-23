import { useQueries, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo } from 'react';

import { tripListsQuery } from '@src/components/trip/notes/useTripLists.ts';
import { buildAgenda } from '@src/lib/agenda.ts';
import { listActivities, listLodgings, listPastTrips, listTransportations, listUpcomingTrips } from '@src/lib/api';
import { tripPhase } from '@src/lib/tripPhase.ts';

import type { TripEntries } from '@src/lib/agenda.ts';
import type { Activity, Lodging, Transportation, Trip, TripListItem } from '@src/types/trips.ts';

// The home page looks closely at the trips under way, the next few and the
// next one. Further out than this, a trip is listed but its bookings are not
// loaded.
const FOCUS_DAYS = 120;
const FOCUS_TRIPS = 3;

/**
 * Everything the home page shows about trips. The bookings are read under the
 * same keys the trip page uses, so each is loaded once and stays in step with
 * edits made there.
 */
export const useHomeData = () => {
  const upcoming = useQuery<Trip[]>({ queryKey: ['upcoming_trips'], queryFn: listUpcomingTrips });
  const past = useQuery<Trip[]>({ queryKey: ['past_trips'], queryFn: listPastTrips });

  const nextTrip = (upcoming.data || []).find((trip) => dayjs(trip.startDate).isAfter(dayjs()));

  const focusTrips = useMemo(() => {
    const trips = upcoming.data || [];
    const underway = trips.filter((trip) => tripPhase(trip).phase === 'underway');
    const soon = trips
      .filter((trip) => {
        const phase = tripPhase(trip);
        return phase.phase === 'upcoming' && phase.daysUntil <= FOCUS_DAYS;
      })
      .slice(0, FOCUS_TRIPS);
    // The next trip, however far off, so there is something to get ready for
    const next = nextTrip && !soon.includes(nextTrip) ? [nextTrip] : [];
    return [...underway, ...soon, ...next];
  }, [upcoming.data, nextTrip]);

  const entryQueries = useQueries({
    queries: focusTrips.flatMap((trip) => [
      {
        queryKey: ['listTransportations', trip.id],
        queryFn: () => listTransportations(trip.id),
      },
      { queryKey: ['listLodgings', trip.id], queryFn: () => listLodgings(trip.id) },
      { queryKey: ['listActivities', trip.id], queryFn: () => listActivities(trip.id) },
      tripListsQuery(trip.id),
    ]),
  });

  const entries: TripEntries[] = focusTrips.map((trip, index) => ({
    trip,
    transportations: entryQueries[index * 4]?.data as Transportation[] | undefined,
    lodgings: entryQueries[index * 4 + 1]?.data as Lodging[] | undefined,
    activities: entryQueries[index * 4 + 2]?.data as Activity[] | undefined,
    listItems: entryQueries[index * 4 + 3]?.data as TripListItem[] | undefined,
  }));

  // Rebuilt only when something was loaded again
  const dataKey = entryQueries.map((query) => query.dataUpdatedAt).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const agenda = useMemo(() => buildAgenda(entries), [focusTrips, dataKey]);

  const underway = focusTrips.filter((trip) => tripPhase(trip).phase === 'underway');
  return {
    upcoming,
    past,
    entries,
    agenda,
    underway,
    nextTrip,
    entriesPending: entryQueries.some((query) => query.isPending),
  };
};
