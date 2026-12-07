import { uploadAttachments } from '@src/lib/api/pocketbase/attachments.ts';
import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { convertSavedToBrowserDate, startDateInYearFilter } from '@src/lib/time.ts';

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

export const listExpensesByYear = async (year: string): Promise<Expense[]> => {
  const filter = startDateInYearFilter('trip.startDate', year);
  const res = await expenses.getList<Expense>(1, 1000, {
    filter,
    sort: '-occurredOn,-created',
  });
  return res.items.map((entry) => {
    return {
      ...entry,
      occurredOn: entry.occurredOn ? convertSavedToBrowserDate(entry.occurredOn) : entry.occurredOn,
    } as unknown as Expense;
  });
};

export const createExpense = async (payload: CreateExpense): Promise<Expense> => {
  return (await expenses.create(payload)) as Expense;
};

export const updateExpense = async (expenseId: string, payload: Partial<CreateExpense>): Promise<Expense> => {
  return (await expenses.update(expenseId, payload)) as Expense;
};

export const deleteExpense = async (expenseId: string) => {
  return expenses.delete(expenseId);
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
