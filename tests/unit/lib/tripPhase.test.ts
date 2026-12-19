import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { tripDays, tripPhase } from '@src/lib/tripPhase';

// Trips are saved from the browser's midnight on the first day to the end of the last
const trip = (start: string, end: string) => ({
  startDate: dayjs(`${start}T00:00:00`).toISOString(),
  endDate: dayjs(`${end}T23:59:59`).toISOString(),
});

describe('tripPhase', () => {
  const now = dayjs('2026-12-18T15:00:00');

  it('counts the days until a trip starts', () => {
    expect(tripPhase(trip('2027-01-11', '2027-01-22'), now)).toEqual({
      phase: 'upcoming',
      daysUntil: 24,
      totalDays: 12,
    });
  });

  it('says which day of a trip today is', () => {
    expect(tripPhase(trip('2026-12-16', '2026-12-20'), now)).toEqual({ phase: 'underway', day: 3, totalDays: 5 });
  });

  it('treats the first and the last day as part of the trip', () => {
    expect(tripPhase(trip('2026-12-18', '2026-12-18'), now)).toMatchObject({ phase: 'underway', day: 1 });
    expect(tripPhase(trip('2026-12-10', '2026-12-18'), now)).toMatchObject({ phase: 'underway', day: 9 });
  });

  it('counts the days since a trip ended', () => {
    expect(tripPhase(trip('2026-12-01', '2026-12-05'), now)).toEqual({ phase: 'past', daysAgo: 13, totalDays: 5 });
  });
});

describe('tripDays', () => {
  it('lists every calendar day of a trip', () => {
    const days = tripDays(trip('2026-12-30', '2027-01-02')).map((day) => day.format('YYYY-MM-DD'));
    expect(days).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});
