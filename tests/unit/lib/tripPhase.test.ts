import dayjs from 'dayjs';
import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';

import { formatCalendarSpan } from '@src/lib/hooks/useTripPhaseLabel';
import { calendarSpan, tripDays, tripPhase } from '@src/lib/tripPhase';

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

describe('calendarSpan', () => {
  const span = (from: string, to: string) => calendarSpan(dayjs(from), dayjs(to));

  it('counts days under a month', () => {
    expect(span('2026-12-01', '2026-12-25')).toEqual({ years: 0, months: 0, days: 24 });
  });

  it('counts whole months and the days left over', () => {
    expect(span('2026-07-11', '2026-12-20')).toEqual({ years: 0, months: 5, days: 9 });
    expect(span('2026-01-31', '2026-03-01')).toEqual({ years: 0, months: 1, days: 1 });
  });

  it('counts years', () => {
    expect(span('2025-10-02', '2026-12-20')).toEqual({ years: 1, months: 2, days: 18 });
  });
});

describe('formatCalendarSpan', () => {
  // the English strings, as in public/locales/en-US/translation.json
  const english = {
    span_days_one: '{{count}} day',
    span_days_other: '{{count}} days',
    span_join: '{{first}}, {{second}}',
    span_months_one: '{{count}} month',
    span_months_other: '{{count}} months',
    span_years_one: '{{count}} year',
    span_years_other: '{{count}} years',
  };
  const t = i18next.createInstance();
  beforeAll(() => t.init({ lng: 'en-US', resources: { 'en-US': { translation: english } } }));
  const format = (years: number, months: number, days: number) => formatCalendarSpan(t.t, { years, months, days });

  it('says the two largest units', () => {
    expect(format(0, 0, 1)).toBe('1 day');
    expect(format(0, 0, 24)).toBe('24 days');
    expect(format(0, 5, 9)).toBe('5 months, 9 days');
    expect(format(0, 1, 0)).toBe('1 month');
    expect(format(1, 2, 18)).toBe('1 year, 2 months');
    expect(format(2, 0, 3)).toBe('2 years');
  });
});
