import { useTranslation } from 'react-i18next';

import { tripPhase } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

/** Where a trip stands, in a few words: "Day 3 of 5", "In 24 days" */
export const useTripPhaseLabel = () => {
  const { t } = useTranslation();
  return (trip: Trip) => {
    const phase = tripPhase(trip);
    if (phase.phase === 'underway') {
      return t('trip_day_of', 'Day {{day}} of {{total}}', { day: phase.day, total: phase.totalDays });
    }
    if (phase.phase === 'upcoming') {
      return phase.daysUntil === 1
        ? t('trip_starts_tomorrow', 'Starts tomorrow')
        : t('trip_starts_in', 'In {{count}} days', { count: phase.daysUntil });
    }
    return t('trip_ended', 'Ended {{count}} days ago', { count: phase.daysAgo });
  };
};
