import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { ExpenseSummary } from '@src/types/expenses';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips';

const listTripsByYear = vi.fn();
const listTransportationsByYear = vi.fn();
const listLodgingsByYear = vi.fn();
const getExpenseSummaryForYear = vi.fn();
const listActivitiesByYear = vi.fn();

vi.mock('@src/lib/api', () => ({
  listAllTrips: async () => [],
  listExpenseTripsByYear: async () => [],
  listTripsByYear: (...args: unknown[]) => listTripsByYear(...args),
  listTransportationsByYear: (...args: unknown[]) => listTransportationsByYear(...args),
  listLodgingsByYear: (...args: unknown[]) => listLodgingsByYear(...args),
  getExpenseSummaryForYear: (...args: unknown[]) => getExpenseSummaryForYear(...args),
  listActivitiesByYear: (...args: unknown[]) => listActivitiesByYear(...args),
}));

const currentUser: { user: { currencyCode?: string } | undefined } = { user: { currencyCode: 'USD' } };
vi.mock('@src/auth/useCurrentUser', () => ({
  useCurrentUser: () => currentUser,
}));

let outbox: { tripId: string; collection: string; recordId: string }[] = [];
vi.mock('@src/lib/offline/outbox', () => ({
  useOutbox: () => ({ outbox }),
}));

const { useTravelBoardStatistics } = await import('@src/pages/TravelBoard/useTravelBoardStatistics');

const paris = { id: 'paris', name: 'Paris', latitude: '48.85', longitude: '2.35' };
const tokyo = { id: 'tokyo', name: 'Tokyo', latitude: '35.68', longitude: '139.65' };

const aTrip = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 't1',
    name: 'Trip',
    startDate: '2026-06-01',
    endDate: '2026-06-10',
    destinations: [],
    ...overrides,
  }) as unknown as Trip;

const summary = (overrides: Partial<ExpenseSummary> = {}): ExpenseSummary => ({
  currency: 'USD',
  count: 0,
  converted: {},
  total: 0,
  complete: true,
  missingRates: [],
  byCurrency: [],
  byCategory: [],
  ...overrides,
});

const renderStats = async (year = '2026') => {
  const rendered = renderHook(() => useTravelBoardStatistics(year), { wrapper: withQueryClient() });
  await waitFor(() => expect(rendered.result.current.stats).not.toBeNull());
  return rendered;
};

beforeEach(() => {
  vi.clearAllMocks();
  outbox = [];
  currentUser.user = { currencyCode: 'USD' };
  listTripsByYear.mockResolvedValue([]);
  listTransportationsByYear.mockResolvedValue([]);
  listLodgingsByYear.mockResolvedValue([]);
  getExpenseSummaryForYear.mockResolvedValue(summary());
  listActivitiesByYear.mockResolvedValue([]);
});

describe('with no trips', () => {
  it('reports zeroes rather than nothing', async () => {
    const { result } = await renderStats();

    expect(result.current.stats).toMatchObject({
      totalTrips: 0,
      totalDestinations: 0,
      totalDays: 0,
      totalNights: 0,
      totalExpenseAmount: 0,
      totalActivities: 0,
      avgActivitiesPerTrip: 0,
      markers: [],
    });
  });
});

describe('trip totals', () => {
  it('counts days inclusively', async () => {
    listTripsByYear.mockResolvedValue([aTrip({ startDate: '2026-06-01', endDate: '2026-06-05' })]);

    const { result } = await renderStats();

    // the 1st to the 5th is five days
    expect(result.current.stats?.totalDays).toBe(5);
    expect(result.current.stats?.totalTrips).toBe(1);
  });

  it('counts a single day trip as one day', async () => {
    listTripsByYear.mockResolvedValue([aTrip({ startDate: '2026-06-01', endDate: '2026-06-01' })]);

    const { result } = await renderStats();

    expect(result.current.stats?.totalDays).toBe(1);
  });

  it('counts each destination once across trips', async () => {
    listTripsByYear.mockResolvedValue([
      aTrip({ id: 't1', destinations: [paris, tokyo] }),
      aTrip({ id: 't2', destinations: [paris] }),
    ]);

    const { result } = await renderStats();

    expect(result.current.stats?.totalDestinations).toBe(2);
  });

  it('puts one map marker on each destination that has coordinates', async () => {
    listTripsByYear.mockResolvedValue([
      aTrip({ id: 't1', name: 'First', destinations: [paris, tokyo] }),
      aTrip({ id: 't2', name: 'Second', destinations: [paris] }),
      aTrip({ id: 't3', name: 'Third', destinations: [{ id: 'nowhere', name: 'Nowhere' }] }),
    ]);

    const { result } = await renderStats();

    expect(result.current.stats?.markers).toHaveLength(2);
    expect(result.current.stats?.markers.map((m) => m.place.id)).toEqual(['paris', 'tokyo']);
    expect(result.current.stats?.markers[0].tripName).toBe('First');
  });
});

describe('transport totals', () => {
  it('counts journeys by mode', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    listTransportationsByYear.mockResolvedValue([
      { id: 'tr1', type: 'flight', departureTime: '2026-06-01T10:00:00', arrivalTime: '2026-06-01T12:00:00' },
      { id: 'tr2', type: 'flight', departureTime: '2026-06-02T10:00:00', arrivalTime: '2026-06-02T11:30:00' },
      { id: 'tr3', type: 'train', departureTime: '2026-06-03T09:00:00', arrivalTime: '2026-06-03T10:00:00' },
    ] as unknown as Transportation[]);

    const { result } = await renderStats();

    expect(result.current.stats?.transCounts).toEqual({ flight: 2, train: 1 });
    expect(result.current.stats?.totalTransTimeMinutes).toBe(120 + 90 + 60);
    expect(result.current.stats?.transTimeByMode).toEqual({ flight: 210, train: 60 });
  });

  // Regression for #369: departure and arrival are local times at each end, so
  // the time zone change has to come out of the duration.
  it('takes time zones into account', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    listTransportationsByYear.mockResolvedValue([
      {
        id: 'tr1',
        type: 'flight',
        departureTime: '2026-06-01T18:00:00',
        arrivalTime: '2026-06-02T07:00:00',
        metadata: {
          origin: { timezone: 'America/New_York' },
          destination: { timezone: 'Europe/Paris' },
        },
      },
    ] as unknown as Transportation[]);

    const { result } = await renderStats();

    // 18:00 in New York to 07:00 in Paris the next day is seven hours
    expect(result.current.stats?.totalTransTimeMinutes).toBe(420);
  });

  it('ignores a journey that arrives before it departs', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    listTransportationsByYear.mockResolvedValue([
      { id: 'tr1', type: 'flight', departureTime: '2026-06-01T12:00:00', arrivalTime: '2026-06-01T10:00:00' },
    ] as unknown as Transportation[]);

    const { result } = await renderStats();

    expect(result.current.stats?.totalTransTimeMinutes).toBe(0);
    // the journey is still counted, only its duration is dropped
    expect(result.current.stats?.transCounts).toEqual({ flight: 1 });
    expect(result.current.stats?.transTimeByMode).toEqual({});
  });
});

describe('lodging totals', () => {
  // Regression for #368: nights are the calendar days crossed.
  it('counts nights by calendar day', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    listLodgingsByYear.mockResolvedValue([
      { id: 'l1', type: 'hotel', startDate: '2026-06-01T15:00:00', endDate: '2026-06-04T11:00:00' },
      { id: 'l2', type: 'home', startDate: '2026-06-04T18:00:00', endDate: '2026-06-05T09:00:00' },
    ] as unknown as Lodging[]);

    const { result } = await renderStats();

    // three calendar days, then one overnight stay
    expect(result.current.stats?.totalNights).toBe(4);
    expect(result.current.stats?.lodgingNightsByType).toEqual({ hotel: 3, home: 1 });
    expect(result.current.stats?.lodgingCountsByType).toEqual({ hotel: 1, home: 1 });
    expect(result.current.stats?.totalLodgings).toBe(2);
  });

  it('files a stay without a type under other', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    listLodgingsByYear.mockResolvedValue([
      { id: 'l1', startDate: '2026-06-01T15:00:00', endDate: '2026-06-02T11:00:00' },
    ] as unknown as Lodging[]);

    const { result } = await renderStats();

    expect(result.current.stats?.lodgingCountsByType).toEqual({ other: 1 });
  });
});

describe('expense totals', () => {
  // Regression for #363: the headline total is in the converted currency.
  it("shows the server's total in the user currency and keeps the original amounts", async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    getExpenseSummaryForYear.mockResolvedValue(
      summary({
        count: 2,
        total: 150,
        byCurrency: [
          { currency: 'EUR', total: 90, count: 1, converted: 100 },
          { currency: 'USD', total: 50, count: 1, converted: 50 },
        ],
      })
    );

    const { result } = await renderStats();

    await waitFor(() => expect(result.current.stats?.numCurrencies).toBe(2));
    expect(getExpenseSummaryForYear).toHaveBeenCalledWith('2026');
    expect(result.current.stats?.totalExpenseAmount).toBe(150);
    expect(result.current.stats?.userCurrency).toBe('USD');
    expect(result.current.stats?.totalsByCurrency).toEqual({ EUR: 90, USD: 50 });
    expect(result.current.stats?.missingRates).toEqual([]);
  });

  it('passes on the currencies that have no exchange rate', async () => {
    listTripsByYear.mockResolvedValue([aTrip()]);
    getExpenseSummaryForYear.mockResolvedValue(
      summary({
        count: 1,
        complete: false,
        missingRates: ['JPY'],
        byCurrency: [{ currency: 'JPY', total: 4000, count: 1, converted: null }],
      })
    );

    const { result } = await renderStats();

    await waitFor(() => expect(result.current.stats?.missingRates).toEqual(['JPY']));
    expect(result.current.stats?.totalExpenseAmount).toBe(0);
  });

  it('falls back to USD when the user has no currency set', async () => {
    currentUser.user = {};
    listTripsByYear.mockResolvedValue([aTrip()]);

    const { result } = await renderStats();

    expect(result.current.stats?.userCurrency).toBe('USD');
    expect(result.current.stats?.isDefaultCurrency).toBe(true);
  });

  it("counts the year's expense changes that the server's total leaves out until they are synced", async () => {
    listTripsByYear.mockResolvedValue([aTrip({ id: 't1' }), aTrip({ id: 't2' })]);
    outbox = [
      { tripId: 't1', collection: 'trip_expenses', recordId: 'e1' },
      { tripId: 't2', collection: 'trip_expenses', recordId: 'e2' },
      { tripId: 't1', collection: 'activities', recordId: 'a1' },
      { tripId: 'another-year', collection: 'trip_expenses', recordId: 'e3' },
    ];

    const { result } = await renderStats();

    expect(result.current.stats?.pendingExpenseChanges).toBe(2);
  });
});

describe('activity totals', () => {
  it('averages activities over the trips', async () => {
    listTripsByYear.mockResolvedValue([aTrip({ id: 't1' }), aTrip({ id: 't2' })]);
    listActivitiesByYear.mockResolvedValue([
      { id: 'a1', name: 'Louvre' },
      { id: 'a2', name: 'Orsay' },
      { id: 'a3', name: 'Eiffel Tower' },
    ] as unknown as Activity[]);

    const { result } = await renderStats();

    await waitFor(() => expect(result.current.stats?.totalActivities).toBe(3));
    expect(result.current.stats?.avgActivitiesPerTrip).toBeCloseTo(1.5, 5);
  });
});

describe('without a year', () => {
  it('does not ask for anything', () => {
    renderHook(() => useTravelBoardStatistics(null), { wrapper: withQueryClient() });

    expect(listTripsByYear).not.toHaveBeenCalled();
  });
});
