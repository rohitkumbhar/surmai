import type { Cost } from '@src/types/trips.ts';

// Expenses converted to one currency and totalled by the server (the
// backend/expenses package), so the web app and AI assistants show the same
// numbers.
export type ExpenseSummary = {
  // the currency converted amounts are in: the trip budget's, else the user's, else USD
  currency: string;
  count: number;
  // expense id to its cost in `currency`; missing for an expense with no exchange rate
  converted: Record<string, Cost>;
  // the sum of the converted costs
  total: number;
  // false when some expenses could not be converted, so `total` leaves them out
  complete: boolean;
  // currencies with no exchange rate
  missingRates: string[];
  byCurrency: { currency: string; total: number; count: number; converted: number | null }[];
  byCategory: { category: string; total: number; count: number }[];
  budget?: Cost;
  // budget minus total, only when complete
  remaining?: Cost;
};
