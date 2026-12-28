import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { TRIP_PARTS } from '@src/lib/offline/outbox.ts';
import { getSavedTrip } from '@src/lib/offline/savedData.ts';
import {
  NeedsConnectionError,
  queueCreate,
  queueDelete,
  queueUpdate,
  writeOrQueueOnce,
} from '@src/lib/offline/writes.ts';

import type { RecordCollection } from '@src/lib/offline/outbox.ts';

export type SaveEntityExpense = {
  name: string;
  cost: { value: number; currency: string };
  occurredOn: string;
  category: string;
  paidBy?: string;
};

export type SaveEntityPayload = {
  entityId?: string;
  expense?: SaveEntityExpense;
  existingExpenseId?: string;
  existingAttachmentIds?: string[];
  entityData: Record<string, unknown>;
};

/** Does on this device what the save routes do on the server, for the outbox. */
const queueSaveEntity = async (tripId: string, collection: RecordCollection, payload: SaveEntityPayload) => {
  const saved = await getSavedTrip(tripId);
  const expenses = saved?.expenses || [];
  const hasCost = !!payload.expense?.cost && payload.expense.cost.value > 0;

  let expenseId = payload.existingExpenseId || '';
  if (hasCost && payload.expense) {
    if (expenseId && expenses.some((expense) => expense.id === expenseId)) {
      await queueUpdate(tripId, 'trip_expenses', expenseId, {
        cost: payload.expense.cost,
        paidBy: payload.expense.paidBy,
      });
    } else {
      const { name, cost, occurredOn, category, paidBy } = payload.expense;
      const values = { name, cost, occurredOn, category, paidBy };
      const expense = await queueCreate<{ id: string }>(tripId, 'trip_expenses', values);
      expenseId = expense.id;
    }
  } else if (expenseId) {
    await queueDelete(tripId, 'trip_expenses', expenseId);
    expenseId = '';
  }

  const values = {
    ...payload.entityData,
    attachmentReferences: payload.existingAttachmentIds || [],
    expenseId,
  };
  const existing = payload.entityId
    ? (saved?.[TRIP_PARTS[collection]] as { id: string }[] | undefined)?.some(
        (record) => record.id === payload.entityId
      )
    : false;
  return existing && payload.entityId
    ? queueUpdate(tripId, collection, payload.entityId, values)
    : queueCreate(tripId, collection, values);
};

const sendSaveEntityRequest = async (
  tripId: string,
  endpoint: string,
  payload: SaveEntityPayload,
  files: File[]
): Promise<unknown> => {
  const collection = (
    {
      'save-transportation': 'transportations',
      'save-lodging': 'lodgings',
      'save-activity': 'activities',
    } as const
  )[endpoint as 'save-transportation'];

  // The save routes may create an expense, so a request that got no answer is not sent again from the outbox
  return writeOrQueueOnce(
    tripId,
    () => sendToServer(tripId, endpoint, payload, files),
    async () => {
      if (files.length > 0) throw new NeedsConnectionError();
      return queueSaveEntity(tripId, collection, payload);
    }
  );
};

const sendToServer = async (tripId: string, endpoint: string, payload: SaveEntityPayload, files: File[]) => {
  const formData = new FormData();
  formData.append('payload', JSON.stringify(payload));
  files.forEach((f) => formData.append('files', f));

  return await pb.send(`/api/surmai/trip/${tripId}/${endpoint}`, {
    method: 'POST',
    body: formData,
  });
};

export const saveTransportation = (tripId: string, payload: SaveEntityPayload, files: File[]) => {
  return sendSaveEntityRequest(tripId, 'save-transportation', payload, files);
};

export const saveLodging = (tripId: string, payload: SaveEntityPayload, files: File[]) => {
  return sendSaveEntityRequest(tripId, 'save-lodging', payload, files);
};

export const saveActivity = (tripId: string, payload: SaveEntityPayload, files: File[]) => {
  return sendSaveEntityRequest(tripId, 'save-activity', payload, files);
};
