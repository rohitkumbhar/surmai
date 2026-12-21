import { uploadAttachments } from '@src/lib/api/pocketbase/attachments.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { newRecordId } from '@src/lib/offline/outbox.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { queueCreate, queueDelete, queueUpdate, writeOrQueue } from '@src/lib/offline/writes.ts';
import { ALL_YEARS, convertSavedToBrowserDate, startDateInYearFilter } from '@src/lib/time.ts';

import type { ExpenseSummary } from '@src/types/expenses.ts';
import type { Attachment, CreateExpense, Expense } from '@src/types/trips.ts';

const expenses = pb.collection('trip_expenses');

export const fetchExpenses = async (tripId?: string): Promise<Expense[]> => {
  const filter = tripId ? `trip="${tripId}"` : undefined;
  const res = await expenses.getList<Expense>(1, 1000, {
    filter,
    sort: '-occurredOn,-created',
  });
  return res.items;
};

export const listExpenses = async (tripId?: string): Promise<Expense[]> => {
  const items = tripId ? await readTripPart(tripId, 'expenses', () => fetchExpenses(tripId)) : await fetchExpenses();
  return items.map((entry) => {
    return {
      ...entry,
      occurredOn: entry.occurredOn ? convertSavedToBrowserDate(entry.occurredOn) : entry.occurredOn,
    } as unknown as Expense;
  });
};

// Which trip each expense of a year (or of every year, with 'all') belongs to, for the
// Travel Board's cost per trip. The amounts come from the server's summary, converted.
export const listExpenseTripsByYear = async (year: string): Promise<{ id: string; trip: string }[]> => {
  const options = { fields: 'id,trip', sort: 'occurredOn' };
  return year === ALL_YEARS
    ? expenses.getFullList(options)
    : expenses.getFullList({ ...options, filter: startDateInYearFilter('trip.startDate', year) });
};

// The server converts and totals expenses, so every view shows the same numbers.
export const fetchTripExpenseSummary = (tripId: string): Promise<ExpenseSummary> => {
  return pb.send(`/api/surmai/trip/${tripId}/expenses/summary`, { method: 'GET' });
};

export const getTripExpenseSummary = (tripId: string): Promise<ExpenseSummary> => {
  // Without a saved copy, offline reads throw rather than answer undefined
  return readTripPart(tripId, 'expenseSummary', () => fetchTripExpenseSummary(tripId)) as Promise<ExpenseSummary>;
};

// The expenses of the trips that start in a year (or in every year, with 'all'), in the
// user's currency.
export const getExpenseSummaryForYear = (year: string): Promise<ExpenseSummary> => {
  const query =
    year === ALL_YEARS
      ? { tripStartFrom: '1900-01-01', tripStartTo: '2200-01-01' }
      : { tripStartFrom: `${year}-01-01`, tripStartTo: `${Number(year) + 1}-01-01` };
  return pb.send('/api/surmai/expenses/summary', { method: 'GET', query });
};

// The id is chosen here, so that an expense saved again from the outbox after
// a lost answer is not created twice
export const createExpense = async (payload: CreateExpense): Promise<Expense> => {
  const id = newRecordId();
  return writeOrQueue(
    payload.trip,
    async () => (await expenses.create({ ...payload, id })) as Expense,
    () => queueCreate<Expense>(payload.trip, 'trip_expenses', payload, id)
  );
};

export const updateExpense = async (
  expenseId: string,
  payload: Partial<CreateExpense>,
  tripId = payload.trip
): Promise<Expense> => {
  const live = async () => (await expenses.update(expenseId, payload)) as Expense;
  if (!tripId) return live();
  return writeOrQueue(tripId, live, () => queueUpdate<Expense>(tripId, 'trip_expenses', expenseId, payload));
};

export const deleteExpense = async (expenseId: string, tripId?: string) => {
  const live = () => expenses.delete(expenseId);
  if (!tripId) return live();
  return writeOrQueue(tripId, live, async () => {
    await queueDelete(tripId, 'trip_expenses', expenseId);
    return true;
  });
};

export const addAttachmentsToExpense = async (params: {
  tripId: string;
  expenseId: string;
  files: File[];
}): Promise<{ added: Attachment[] }> => {
  const { tripId, expenseId, files } = params;
  const uploaded = await uploadAttachments(tripId, files);
  const ids = uploaded.map((a) => a.id);
  await expenses.update(expenseId, {
    'attachmentReferences+': ids,
  });
  return { added: uploaded };
};
