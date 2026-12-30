import dayjs from 'dayjs';

import { cruiseTimeOn, isCruise } from '@src/lib/cruise.ts';

import type { Activity, ItineraryLine, Lodging, Transportation, Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export const buildTransportationIndex = (transportations: Transportation[]) => {
  const transportationIndex: { [key: string]: Array<Transportation> } = {};
  transportations?.forEach((tr) => {
    const start = dayjs(tr.departureTime).startOf('day');
    const end = dayjs(tr.arrivalTime).endOf('day');
    for (let m = dayjs(start); m.isBefore(end); m = m.add(1, 'day')) {
      const key = m.toISOString();
      let value = transportationIndex[key];
      if (!value) {
        transportationIndex[key] = [];
        value = transportationIndex[key];
      }
      const exists = value?.find((entry) => entry.id === tr.id);
      if (!exists) {
        transportationIndex[key].push(tr);
      }
    }
  });
  return transportationIndex;
};

export const buildLodgingIndex = (lodgings: Lodging[]) => {
  const lodgingIndex: { [key: string]: Array<Lodging> } = {};
  lodgings?.forEach((lodging) => {
    const start = dayjs(lodging.startDate).startOf('day');
    const end = dayjs(lodging.endDate).endOf('day');
    for (let m = dayjs(start); m.isBefore(end); m = m.add(1, 'day')) {
      const key = m.toISOString();
      let value = lodgingIndex[key];
      if (!value) {
        lodgingIndex[key] = [];
        value = lodgingIndex[key];
      }
      const exists = value?.find((entry) => entry.id === lodging.id);
      if (!exists) {
        lodgingIndex[key].push(lodging);
      }
    }
  });
  return lodgingIndex;
};

export const buildActivitiesIndex = (activities: Activity[]) => {
  const lodgingIndex: { [key: string]: Array<Activity> } = {};
  activities?.forEach((activity) => {
    const start = dayjs(activity.startDate).startOf('day');

    // for (let m = dayjs(start); m.isBefore(end); m = m.add(1, 'day')) {
    const key = start.toISOString();
    let value = lodgingIndex[key];
    if (!value) {
      lodgingIndex[key] = [];
      value = lodgingIndex[key];
    }
    const exists = value?.find((entry) => entry.id === activity.id);
    if (!exists) {
      lodgingIndex[key].push(activity);
    }
    // }
  });
  return lodgingIndex;
};

export function chunk<T>(array: T[], size: number): T[][] {
  if (!array.length) {
    return [];
  }
  const head = array.slice(0, size);
  const tail = array.slice(size);
  return [head, ...chunk(tail, size)];
}

export const compareItineraryLine = (a: ItineraryLine, b: ItineraryLine) => {
  // @ts-expect-error types
  const aStart: string = a.departureTime || a.startDate;
  // @ts-expect-error types
  const bStart: string = b.departureTime || b.startDate;
  return dayjs(aStart).valueOf() - dayjs(bStart).valueOf();
};

type DayIndex<T> = { [key: string]: Array<T> };

const getDailyItinerary = (
  day: string,
  transportationItinerary: DayIndex<Transportation>,
  lodgingsItinerary: DayIndex<Lodging>,
  activitiesItinerary: DayIndex<Activity>
): Array<ItineraryLine> => {
  const d = dayjs(day);
  const daily = [
    ...(transportationItinerary[day] || []).map((e) => ({ ...e, itineraryType: 'transportation', day: d })),
    ...(lodgingsItinerary[day] || []).map((e) => ({ ...e, itineraryType: 'lodging', day: d })),
    ...(activitiesItinerary[day] || []).map((e) => ({ ...e, itineraryType: 'activity', day: d })),
  ];
  return daily.sort(compareItineraryLine);
};

export type ItineraryDay = { day: Dayjs; lines: ItineraryLine[] };

/** When an entry happens on a given day: leaving or arriving, checking in or out. */
const timeOn = (line: ItineraryLine, day: Dayjs) => {
  const on = (date?: string) => !!date && dayjs(date).isSame(day, 'day');
  if (line.itineraryType === 'transportation') {
    const transportation = line as Transportation;
    const inPort = isCruise(transportation) ? cruiseTimeOn(transportation, day) : undefined;
    if (inPort) return dayjs(inPort).valueOf();
    return dayjs(
      on(transportation.departureTime) || !on(transportation.arrivalTime)
        ? transportation.departureTime
        : transportation.arrivalTime
    ).valueOf();
  }
  if (line.itineraryType === 'lodging') {
    const lodging = line as Lodging;
    return dayjs(on(lodging.startDate) || !on(lodging.endDate) ? lodging.startDate : lodging.endDate).valueOf();
  }
  return dayjs((line as Activity).startDate).valueOf();
};

/** The days an entry begins and ends on. */
const endDays = (line: { startDate?: string; endDate?: string; departureTime?: string; arrivalTime?: string }) =>
  [line.startDate, line.endDate, line.departureTime, line.arrivalTime]
    .filter((date) => !!date && dayjs(date).isValid())
    .map((date) => dayjs(date).startOf('day'));

/**
 * Every day of the trip, with what happens on each, and any day outside it on
 * which something begins or ends: the Itinerary tab and the printed itinerary
 * both list these. An entry dated in the wrong year adds a day or two, rather
 * than every day between it and the trip.
 *
 * Days with something else on them (YYYY-MM-DD), such as a journal note from
 * before the trip's dates were changed, are listed too.
 */
export const itineraryDays = (
  trip: Pick<Trip, 'startDate' | 'endDate'>,
  transportations: DayIndex<Transportation>,
  lodgings: DayIndex<Lodging>,
  activities: DayIndex<Activity>,
  otherDays: string[] = []
): ItineraryDay[] => {
  const tripStart = dayjs(trip.startDate).startOf('day');
  const tripEnd = dayjs(trip.endDate).startOf('day');
  const shownDays = new Map<string, Dayjs>();
  for (let day = tripStart; !day.isAfter(tripEnd) && shownDays.size < 400; day = day.add(1, 'day')) {
    shownDays.set(day.toISOString(), day);
  }
  [transportations, lodgings, activities]
    .flatMap((index) => Object.values(index).flat())
    .flatMap(endDays)
    .concat(otherDays.map((day) => dayjs(day).startOf('day')))
    .forEach((day) => shownDays.set(day.toISOString(), day));

  const list: ItineraryDay[] = [];
  for (const day of [...shownDays.values()].sort((a, b) => a.valueOf() - b.valueOf())) {
    const lines = getDailyItinerary(day.toISOString(), transportations, lodgings, activities);
    // A rental car shows on the days it is picked up and returned only
    const shown = lines.filter((line) => {
      if (line.itineraryType !== 'transportation' || (line as Transportation).type !== 'rental_car') return true;
      const rental = line as Transportation;
      return dayjs(rental.departureTime).isSame(day, 'day') || dayjs(rental.arrivalTime).isSame(day, 'day');
    });
    // Where the night is spent comes last, after the day's plans
    const midStay = (line: ItineraryLine) =>
      line.itineraryType === 'lodging' &&
      !dayjs((line as Lodging).startDate).isSame(day, 'day') &&
      !dayjs((line as Lodging).endDate).isSame(day, 'day');
    // The rest in the order they happen that day: a check-out by its time, not the check-in's
    const timed = shown.filter((line) => !midStay(line)).sort((a, b) => timeOn(a, day) - timeOn(b, day));
    list.push({ day, lines: [...timed, ...shown.filter(midStay)] });
  }
  return list;
};
