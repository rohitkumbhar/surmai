import { useQuery } from '@tanstack/react-query';

import { useCurrentUser } from '@src/auth/useCurrentUser';
import { defaultCurrency } from '@src/components/trip/expenses/helper.ts';
import { getTripExpenseSummary, listExpenses } from '@src/lib/api';
import { useOutbox } from '@src/lib/offline/outbox.ts';

import type { ExpenseSummary } from '@src/types/expenses';
import type { ConvertedExpense, Expense, Trip } from '@src/types/trips';

// The server converts the expenses to one currency and totals them (see
// backend/expenses), so these are the same numbers AI assistants get.
export const useTripExpenses = ({ trip }: { trip: Trip }) => {
  const { user } = useCurrentUser();
  // The expenses and the server's summary of them are read together, so the
  // totals never describe a different set of expenses than the list shows,
  // such as for a moment after one is deleted. Under the expenses' key, so that
  // changing an expense refreshes both. The budget and the user's currency
  // decide the currency of the summary.
  const { data, isLoading } = useQuery<{ expenses: Expense[]; summary?: ExpenseSummary }>({
    queryKey: ['listExpenses', trip.id, 'summary', trip.budget?.currency, trip.budget?.value, user?.currencyCode],
    queryFn: async () => {
      const [expenses, summary] = await Promise.allSettled([listExpenses(trip.id), getTripExpenseSummary(trip.id)]);
      if (expenses.status === 'rejected') throw expenses.reason;
      // without a summary the totals show as unavailable
      return { expenses: expenses.value, summary: summary.status === 'fulfilled' ? summary.value : undefined };
    },
  });
  const rawExpenses = data?.expenses;
  const summary = data?.summary;

  // Expenses added, changed or deleted on this device and not yet sent. The
  // summary is the server's, as of the last sync, so it leaves these changes
  // out; the totals are shown as such rather than guessed here.
  const { outbox } = useOutbox();
  const pendingExpenseIds = new Set(
    outbox
      .filter((change) => change.tripId === trip.id && change.collection === 'trip_expenses')
      // Who paid makes no difference to the totals
      .filter((change) => Object.keys(change.fields || {}).join() !== 'paidBy')
      .map((change) => change.recordId)
  );

  const convertedExpenses: ConvertedExpense[] = (rawExpenses || []).map((expense) => ({
    ...expense,
    // the server's conversion is of the cost before the change
    convertedCost: pendingExpenseIds.has(expense.id) ? undefined : summary?.converted[expense.id],
  }));

  const totalsByCurrency = Object.fromEntries(
    (summary?.byCurrency || []).map((entry) => [
      entry.currency,
      { total: entry.total, convertedTotal: entry.converted ?? 0 },
    ])
  );

  return {
    expenseRecords: rawExpenses,
    convertedExpenses,
    totalsByCurrency,
    targetCurrency: summary?.currency || defaultCurrency(trip, user),
    totalConverted: summary?.total ?? 0,
    categoryTotals: Object.fromEntries((summary?.byCategory || []).map((entry) => [entry.category, entry.total])),
    // expense changes the totals leave out until they are synced
    pendingExpenseChanges: pendingExpenseIds.size,
    missingRates: summary?.missingRates || [],
    // the summary could not be read, for example offline from a trip saved
    // before summaries were, so totals are unknown rather than zero
    summaryUnavailable: !isLoading && !summary,
    summary,
    isLoading,
  };
};
