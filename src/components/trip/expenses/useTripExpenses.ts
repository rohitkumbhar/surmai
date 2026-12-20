import { useQuery } from '@tanstack/react-query';

import { useCurrentUser } from '@src/auth/useCurrentUser';
import { getTripExpenseSummary, listExpenses } from '@src/lib/api';

import type { ExpenseSummary } from '@src/types/expenses';
import type { ConvertedExpense, Expense, Trip } from '@src/types/trips';

// The server converts the expenses to one currency and totals them (see
// backend/expenses), so these are the same numbers AI assistants get.
export const useTripExpenses = ({ trip }: { trip: Trip }) => {
  const { user } = useCurrentUser();
  const { data: rawExpenses, isLoading: expenseRecordsLoading } = useQuery<Expense[]>({
    queryKey: ['listExpenses', trip.id],
    queryFn: () => listExpenses(trip.id),
  });

  // Under the expenses' key, so that changing an expense refreshes it too. The
  // budget and the user's currency decide the currency it is in.
  const { data: summary, isLoading: summaryLoading } = useQuery<ExpenseSummary>({
    queryKey: ['listExpenses', trip.id, 'summary', trip.budget?.currency, trip.budget?.value, user?.currencyCode],
    queryFn: () => getTripExpenseSummary(trip.id),
  });

  const convertedExpenses: ConvertedExpense[] = (rawExpenses || []).map((expense) => ({
    ...expense,
    convertedCost: summary?.converted[expense.id],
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
    targetCurrency: summary?.currency || trip.budget?.currency || user?.currencyCode || 'USD',
    totalConverted: summary?.total ?? 0,
    missingRates: summary?.missingRates || [],
    // the summary could not be read, for example offline from a trip saved
    // before summaries were, so totals are unknown rather than zero
    summaryUnavailable: !summaryLoading && !summary,
    summary,
    isLoading: summaryLoading || expenseRecordsLoading,
  };
};
