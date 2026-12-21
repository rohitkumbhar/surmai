import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { calendarSpan, tripPhase } from '@src/lib/tripPhase.ts';

import type { CalendarSpan } from '@src/lib/tripPhase.ts';
import type { Trip } from '@src/types/trips.ts';
import type { TFunction } from 'i18next';

/**
 * A span in the two largest units it has: "24 days", "5 months, 9 days",
 * "1 year, 2 months". Days are left out once it is a year or more.
 */
export const formatCalendarSpan = (t: TFunction, span: CalendarSpan) => {
  const years = span.years > 0 && t('span_years', '{{count}} years', { count: span.years });
  const months = span.months > 0 && t('span_months', '{{count}} months', { count: span.months });
  const days = t('span_days', '{{count}} days', { count: span.days });
  const parts = (span.years > 0 ? [years, months] : span.months > 0 ? [months, span.days > 0 && days] : [days]).filter(
    (part): part is string => !!part
  );
  return parts.length === 2 ? t('span_join', '{{first}}, {{second}}', { first: parts[0], second: parts[1] }) : parts[0];
};

/** Where a trip stands, in a few words: "Day 3 of 5", "In 24 days", "Ended 5 months, 9 days ago" */
export const useTripPhaseLabel = () => {
  const { t } = useTranslation();
  return (trip: Trip) => {
    const phase = tripPhase(trip);
    const today = dayjs();
    if (phase.phase === 'underway') {
      return t('trip_day_of', 'Day {{day}} of {{total}}', { day: phase.day, total: phase.totalDays });
    }
    if (phase.phase === 'upcoming') {
      return phase.daysUntil === 1
        ? t('trip_starts_tomorrow', 'Starts tomorrow')
        : t('trip_starts_in_span', 'In {{span}}', {
            span: formatCalendarSpan(t, calendarSpan(today, dayjs(trip.startDate))),
          });
    }
    return t('trip_ended_span', 'Ended {{span}} ago', {
      span: formatCalendarSpan(t, calendarSpan(dayjs(trip.endDate), today)),
    });
  };
};
