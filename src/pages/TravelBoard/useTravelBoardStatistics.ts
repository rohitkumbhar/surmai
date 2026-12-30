import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo } from 'react';

import { useCurrentUser } from '@src/auth/useCurrentUser';
import {
  listAllTrips,
  listTripsByYear,
  listTransportationsByYear,
  listLodgingsByYear,
  listActivitiesByYear,
  getExpenseSummaryForYear,
  listExpenseTripsByYear,
} from '@src/lib/api';
import { arrivalZone, departureZone } from '@src/lib/bookingZones.ts';
import { useOutbox } from '@src/lib/offline/outbox.ts';
import { ALL_YEARS, countNights, travelMinutes } from '@src/lib/time';
import {
  costPerTrip,
  countriesOf,
  daysAway,
  daysPerMonth,
  flightRoutes,
  modesOf,
  newCountries,
  perYear,
  placesOf,
  staysOf,
} from '@src/pages/TravelBoard/boardStats.ts';

import type { ExpenseSummary } from '@src/types/expenses';
import type { Trip, Transportation, Lodging, Activity, Place } from '@src/types/trips';

export const useTravelBoardStatistics = (year: string | null) => {
  const { user } = useCurrentUser();

  const { data: trips, isPending: tripsPending } = useQuery<Trip[]>({
    queryKey: ['trips', year],
    queryFn: () => listTripsByYear(year!),
    enabled: !!year,
  });

  const { data: transportations, isPending: transPending } = useQuery<Transportation[]>({
    queryKey: ['transportations', year],
    queryFn: () => listTransportationsByYear(year!),
    enabled: !!year,
  });

  const { data: lodgings, isPending: lodgingsPending } = useQuery<Lodging[]>({
    queryKey: ['lodgings', year],
    queryFn: () => listLodgingsByYear(year!),
    enabled: !!year,
  });

  // The server converts the year's expenses to the user's currency (backend/expenses)
  const { data: expenseSummary, isPending: expensesPending } = useQuery<ExpenseSummary>({
    queryKey: ['expenses', year, 'summary', user?.currencyCode],
    queryFn: () => getExpenseSummaryForYear(year!),
    enabled: !!year,
  });

  const { data: activities, isPending: activitiesPending } = useQuery<Activity[]>({
    queryKey: ['activities', year],
    queryFn: () => listActivitiesByYear(year!),
    enabled: !!year,
  });

  // Every trip: the years to choose from, and what came before a year
  const { data: allTrips } = useQuery<Trip[]>({ queryKey: ['all_trips_meta'], queryFn: listAllTrips, enabled: !!year });

  // Which trip each expense belongs to, for the cost of each trip
  const { data: expenseTrips } = useQuery({
    queryKey: ['expense_trips', year],
    queryFn: () => listExpenseTripsByYear(year!),
    enabled: !!year,
  });

  // The server's totals leave out expense changes not yet synced from here
  const { outbox } = useOutbox();

  // What the Travel Board draws beyond the totals: the map, the months, the
  // countries, the ways of travel and the trips, for a year or for all time
  const board = useMemo(() => {
    if (!trips || !year) return null;
    const all = year === ALL_YEARS;
    const yearNumber = Number(year);
    const within = all ? undefined : { from: dayjs(`${year}-01-01`), to: dayjs(`${yearNumber + 1}-01-01`) };
    const days = daysAway(trips, within);
    const countries = countriesOf(trips, { transportations, lodgings, activities });
    const earlier = all ? [] : (allTrips || []).filter((trip) => dayjs(trip.startDate).year() < yearNumber);
    // nothing to compare the first year of travel with
    const previousYearTrips =
      all || earlier.length === 0
        ? undefined
        : (allTrips || []).filter((trip) => dayjs(trip.startDate).year() === yearNumber - 1).length;
    const costs = costPerTrip(expenseTrips || [], expenseSummary?.converted || {});
    const tripRows = [...trips]
      .sort((a, b) => dayjs(b.startDate).valueOf() - dayjs(a.startDate).valueOf())
      .map((trip) => ({ trip, days: daysAway([trip]).size, cost: costs.get(trip.id) }));
    const longestTrip = tripRows.reduce((most, row) => Math.max(most, row.days), 0);

    return {
      all,
      daysAway: days.size,
      months: all ? undefined : daysPerMonth(days, yearNumber),
      years: all ? perYear(trips) : undefined,
      countries,
      newCountries: all ? undefined : newCountries(countries, earlier),
      previousYearTrips,
      flights: flightRoutes(transportations || []),
      modes: modesOf(transportations || []),
      stays: staysOf(lodgings || []),
      places: placesOf(trips),
      tripRows,
      longestTrip,
      byCategory: [...(expenseSummary?.byCategory || [])].sort((a, b) => b.total - a.total),
      firstTrip: [...trips].sort((a, b) => dayjs(a.startDate).valueOf() - dayjs(b.startDate).valueOf())[0],
    };
  }, [trips, year, allTrips, expenseTrips, expenseSummary, transportations, lodgings, activities]);

  const stats = useMemo(() => {
    if (!trips) return null;

    const totalTrips = trips.length;
    if (totalTrips === 0) {
      return {
        totalTrips: 0,
        totalDestinations: 0,
        totalDays: 0,
        totalExpenseAmount: 0,
        userCurrency: user?.currencyCode || 'USD',
        isDefaultCurrency: !user?.currencyCode,
        transCounts: {},
        totalTransTimeMinutes: 0,
        transTimeByMode: {},
        totalLodgings: 0,
        totalNights: 0,
        lodgingCountsByType: {},
        lodgingNightsByType: {},
        totalActivities: 0,
        avgActivitiesPerTrip: 0,
        numCurrencies: 0,
        totalsByCurrency: {},
        missingRates: [],
        pendingExpenseChanges: 0,
        markers: [],
      };
    }

    const transCounts: Record<string, number> = {};
    let totalTransTimeMinutes = 0;
    const transTimeByMode: Record<string, number> = {};

    transportations?.forEach((tr) => {
      transCounts[tr.type] = (transCounts[tr.type] || 0) + 1;
      const duration = travelMinutes(
        tr.departureTime,
        tr.arrivalTime,
        departureZone(tr),
        arrivalZone(tr)
      );
      if (duration > 0) {
        totalTransTimeMinutes += duration;
        transTimeByMode[tr.type] = (transTimeByMode[tr.type] || 0) + duration;
      }
    });

    const totalLodgings = lodgings?.length || 0;
    let totalNights = 0;
    const lodgingCountsByType: Record<string, number> = {};
    const lodgingNightsByType: Record<string, number> = {};

    lodgings?.forEach((l) => {
      const type = l.type || 'other';
      lodgingCountsByType[type] = (lodgingCountsByType[type] || 0) + 1;
      const nights = countNights(l.startDate, l.endDate);
      if (nights > 0) {
        totalNights += nights;
        lodgingNightsByType[type] = (lodgingNightsByType[type] || 0) + nights;
      }
    });

    const userCurrency = expenseSummary?.currency || user?.currencyCode || 'USD';
    const isDefaultCurrency = !user?.currencyCode;

    const totalExpenseAmount = expenseSummary?.total || 0;
    const totalsByCurrency: Record<string, number> = Object.fromEntries(
      (expenseSummary?.byCurrency || []).map((entry) => [entry.currency, entry.total])
    );
    const missingRates = expenseSummary?.missingRates || [];
    const yearTripIds = new Set(trips.map((trip) => trip.id));
    const pendingExpenseChanges = outbox.filter(
      (change) => change.collection === 'trip_expenses' && yearTripIds.has(change.tripId)
    ).length;

    let totalDays = 0;
    const uniqueDestinations = new Set<string>();
    trips.forEach((trip) => {
      const days = dayjs(trip.endDate).diff(dayjs(trip.startDate), 'day') + 1;
      if (days > 0) totalDays += days;
      trip.destinations?.forEach((d) => uniqueDestinations.add(d.id));
    });

    // Map markers
    const markers: { place: Place; tripId: string; tripName: string }[] = [];
    const seenPlaces = new Set<string>();
    trips.forEach((trip) => {
      trip.destinations?.forEach((dest) => {
        if (dest.latitude && dest.longitude && !seenPlaces.has(dest.id)) {
          markers.push({ place: dest, tripId: trip.id, tripName: trip.name });
          seenPlaces.add(dest.id);
        }
      });
    });

    return {
      totalTrips,
      totalDestinations: uniqueDestinations.size,
      totalDays,
      totalExpenseAmount,
      userCurrency,
      isDefaultCurrency,
      transCounts,
      totalTransTimeMinutes,
      transTimeByMode,
      totalLodgings,
      totalNights,
      lodgingCountsByType,
      lodgingNightsByType,
      totalActivities: activities?.length || 0,
      avgActivitiesPerTrip: totalTrips > 0 ? (activities?.length || 0) / totalTrips : 0,
      numCurrencies: Object.keys(totalsByCurrency).length,
      totalsByCurrency,
      missingRates,
      pendingExpenseChanges,
      markers,
    };
  }, [trips, transportations, lodgings, expenseSummary, activities, user, outbox]);

  return {
    stats,
    board,
    isLoading: tripsPending || transPending || lodgingsPending || expensesPending || activitiesPending,
  };
};
