import dayjs from 'dayjs';

import type { Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export type TripPhase =
  | { phase: 'upcoming'; daysUntil: number; totalDays: number }
  | { phase: 'underway'; day: number; totalDays: number }
  | { phase: 'past'; daysAgo: number; totalDays: number };

/**
 * Where a trip stands relative to today, counted in calendar days. Trip dates
 * are saved from the browser's midnight, so they are compared as local days.
 */
export const tripPhase = (trip: Pick<Trip, 'startDate' | 'endDate'>, now: Dayjs = dayjs()): TripPhase => {
  const today = now.startOf('day');
  const start = dayjs(trip.startDate).startOf('day');
  const end = dayjs(trip.endDate).startOf('day');
  const totalDays = Math.max(end.diff(start, 'day') + 1, 1);

  if (today.isBefore(start)) {
    return { phase: 'upcoming', daysUntil: start.diff(today, 'day'), totalDays };
  }
  if (today.isAfter(end)) {
    return { phase: 'past', daysAgo: today.diff(end, 'day'), totalDays };
  }
  return { phase: 'underway', day: today.diff(start, 'day') + 1, totalDays };
};

/** Each calendar day of a trip, from the first to the last. */
export const tripDays = (trip: Pick<Trip, 'startDate' | 'endDate'>): Dayjs[] => {
  const start = dayjs(trip.startDate).startOf('day');
  const { totalDays } = tripPhase(trip);
  return Array.from({ length: Math.min(totalDays, 366) }, (_, i) => start.add(i, 'day'));
};

/** "Dec 16 – 20, 2026" style range, or one date for a day trip. */
export const formatTripDates = (trip: Pick<Trip, 'startDate' | 'endDate'>) => {
  const start = dayjs(trip.startDate);
  const end = dayjs(trip.endDate);
  if (end.startOf('day').isSame(start.startOf('day'))) {
    return start.format('ll');
  }
  return `${start.format('ll')} – ${end.format('ll')}`;
};

export type CalendarSpan = { years: number; months: number; days: number };

/**
 * The time from one day to a later one in calendar years, months and days, the
 * way people say it: Jan 31 to Mar 1 is one month and one day.
 */
export const calendarSpan = (from: Dayjs, to: Dayjs): CalendarSpan => {
  let cursor = from.startOf('day');
  const end = to.startOf('day');
  const years = end.diff(cursor, 'year');
  cursor = cursor.add(years, 'year');
  const months = end.diff(cursor, 'month');
  cursor = cursor.add(months, 'month');
  return { years, months, days: end.diff(cursor, 'day') };
};
