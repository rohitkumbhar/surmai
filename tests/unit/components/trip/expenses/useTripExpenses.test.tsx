import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { ExpenseSummary } from '@src/types/expenses';
import type { Expense, Trip } from '@src/types/trips';

const listExpenses = vi.fn();
const getTripExpenseSummary = vi.fn();

vi.mock('@src/lib/api', () => ({
  listExpenses: (...args: unknown[]) => listExpenses(...args),
  getTripExpenseSummary: (...args: unknown[]) => getTripExpenseSummary(...args),
}));

const currentUser: { user: { currencyCode?: string } | undefined } = { user: { currencyCode: 'USD' } };
vi.mock('@src/auth/useCurrentUser', () => ({
  useCurrentUser: () => currentUser,
}));

let outbox: {
  tripId: string;
  collection: string;
  recordId: string;
  action: string;
  fields?: Record<string, unknown>;
}[] = [];
vi.mock('@src/lib/offline/outbox', () => ({
  useOutbox: () => ({ outbox }),
}));

const { useTripExpenses } = await import('@src/components/trip/expenses/useTripExpenses');

const trip = (budgetCurrency = 'EUR') =>
  ({
    id: 't1',
    name: 'Paris',
    ownerId: 'u1',
    startDate: '2026-06-01',
    endDate: '2026-06-10',
    budget: { currency: budgetCurrency, value: 1000 },
  }) as Trip;

const summary = (overrides: Partial<ExpenseSummary> = {}): ExpenseSummary => ({
  currency: 'EUR',
  count: 0,
  converted: {},
  total: 0,
  complete: true,
  missingRates: [],
  byCurrency: [],
  byCategory: [],
  ...overrides,
});

const renderExpenses = async (tripRecord = trip()) => {
  const rendered = renderHook(() => useTripExpenses({ trip: tripRecord }), { wrapper: withQueryClient() });
  await waitFor(() => expect(rendered.result.current.isLoading).toBe(false));
  return rendered;
};

beforeEach(() => {
  vi.clearAllMocks();
  outbox = [];
  currentUser.user = { currencyCode: 'USD' };
  listExpenses.mockResolvedValue([]);
  getTripExpenseSummary.mockResolvedValue(summary());
});

it("reads the trip's expenses and the server's summary of them", async () => {
  await renderExpenses();

  expect(listExpenses).toHaveBeenCalledWith('t1');
  expect(getTripExpenseSummary).toHaveBeenCalledWith('t1');
});

it('gives each expense the converted cost from the server', async () => {
  listExpenses.mockResolvedValue([
    { id: 'e1', name: 'Hotel', trip: 't1', cost: { value: 80, currency: 'GBP' } },
  ] as Expense[]);
  getTripExpenseSummary.mockResolvedValue(
    summary({ count: 1, total: 90, converted: { e1: { value: 90, currency: 'EUR' } } })
  );

  const { result } = await renderExpenses(trip('EUR'));

  expect(result.current.targetCurrency).toBe('EUR');
  expect(result.current.totalConverted).toBe(90);
  expect(result.current.convertedExpenses[0].convertedCost).toEqual({ currency: 'EUR', value: 90 });
});

it('totals the original amounts by currency', async () => {
  getTripExpenseSummary.mockResolvedValue(
    summary({
      byCurrency: [
        { currency: 'EUR', total: 45, count: 1, converted: 45 },
        { currency: 'GBP', total: 80, count: 1, converted: 90 },
      ],
    })
  );

  const { result } = await renderExpenses(trip('EUR'));

  expect(result.current.totalsByCurrency).toEqual({
    EUR: { total: 45, convertedTotal: 45 },
    GBP: { total: 80, convertedTotal: 90 },
  });
});

it('leaves an expense without an exchange rate unconverted, and says which rates are missing', async () => {
  listExpenses.mockResolvedValue([
    { id: 'e1', name: 'Sushi', trip: 't1', cost: { value: 4000, currency: 'JPY' } },
  ] as Expense[]);
  getTripExpenseSummary.mockResolvedValue(
    summary({
      count: 1,
      complete: false,
      missingRates: ['JPY'],
      byCurrency: [{ currency: 'JPY', total: 4000, count: 1, converted: null }],
    })
  );

  const { result } = await renderExpenses();

  expect(result.current.convertedExpenses[0].convertedCost).toBeUndefined();
  expect(result.current.missingRates).toEqual(['JPY']);
  expect(result.current.totalsByCurrency.JPY).toEqual({ total: 4000, convertedTotal: 0 });
});

it('reports loading until both queries settle', () => {
  listExpenses.mockReturnValue(new Promise(() => {}));
  getTripExpenseSummary.mockReturnValue(new Promise(() => {}));

  const { result } = renderHook(() => useTripExpenses({ trip: trip() }), { wrapper: withQueryClient() });

  expect(result.current.isLoading).toBe(true);
});

it('says the totals are unavailable when the summary cannot be read, rather than showing zero', async () => {
  listExpenses.mockResolvedValue([
    { id: 'e1', name: 'Hotel', trip: 't1', cost: { value: 80, currency: 'GBP' } },
  ] as Expense[]);
  getTripExpenseSummary.mockRejectedValue(new Error('not saved for offline use'));

  const { result } = await renderExpenses();

  expect(result.current.summaryUnavailable).toBe(true);
  expect(result.current.convertedExpenses[0].convertedCost).toBeUndefined();
});

it('returns no expenses rather than failing when there are none', async () => {
  const { result } = await renderExpenses();

  expect(result.current.convertedExpenses).toEqual([]);
  expect(result.current.totalsByCurrency).toEqual({});
  expect(result.current.missingRates).toEqual([]);
  expect(result.current.summaryUnavailable).toBe(false);
});

it("takes the category totals from the server's summary", async () => {
  getTripExpenseSummary.mockResolvedValue(
    summary({
      total: 130,
      byCategory: [
        { category: 'lodging', total: 100, count: 1 },
        { category: 'food', total: 30, count: 2 },
      ],
    })
  );

  const { result } = await renderExpenses();

  expect(result.current.totalConverted).toBe(130);
  expect(result.current.categoryTotals).toEqual({ lodging: 100, food: 30 });
});

it('keeps the totals as the server has them while expense changes wait to be synced, and counts those changes', async () => {
  listExpenses.mockResolvedValue([
    { id: 'e1', name: 'Hotel', trip: 't1', cost: { value: 120, currency: 'EUR' } },
    { id: 'e2', name: 'Lunch', trip: 't1', cost: { value: 20, currency: 'EUR' } },
    { id: 'e4', name: 'Taxi', trip: 't1', cost: { value: 15, currency: 'GBP' } },
  ] as Expense[]);
  getTripExpenseSummary.mockResolvedValue(
    summary({
      count: 3,
      total: 140,
      converted: {
        e1: { value: 100, currency: 'EUR' },
        e2: { value: 20, currency: 'EUR' },
        e3: { value: 20, currency: 'EUR' },
      },
    })
  );
  outbox = [
    { tripId: 't1', collection: 'trip_expenses', recordId: 'e1', action: 'update' },
    { tripId: 't1', collection: 'trip_expenses', recordId: 'e3', action: 'delete' },
    { tripId: 't1', collection: 'trip_expenses', recordId: 'e4', action: 'create' },
    // who paid for the lunch changes no total
    { tripId: 't1', collection: 'trip_expenses', recordId: 'e2', action: 'update', fields: { paidBy: {} } },
    { tripId: 't1', collection: 'lodgings', recordId: 'l1', action: 'update' },
    { tripId: 't2', collection: 'trip_expenses', recordId: 'x1', action: 'create' },
  ];

  const { result } = await renderExpenses();

  expect(result.current.totalConverted).toBe(140);
  expect(result.current.pendingExpenseChanges).toBe(3);
  const converted = Object.fromEntries(result.current.convertedExpenses.map((e) => [e.id, e.convertedCost]));
  // the server converted the hotel's cost before it was changed here
  expect(converted).toEqual({ e1: undefined, e2: { value: 20, currency: 'EUR' }, e4: undefined });
});
