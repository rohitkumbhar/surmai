/**
 * Changes to a trip made while the server cannot be reached go to the outbox,
 * and show in the saved copy until they are sent.
 */
import { checkServer, isReachable } from '@src/lib/offline/connectivity.ts';
import {
  addChange,
  changedFields,
  editableValues,
  hasPendingChanges,
  newRecordId,
  TRIP_PARTS,
} from '@src/lib/offline/outbox.ts';
import { isUnreachableError, NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { getSavedTrip } from '@src/lib/offline/savedData.ts';
import { syncChanges } from '@src/lib/offline/upload.ts';

import type { RecordCollection, SyncedCollection } from '@src/lib/offline/outbox.ts';

type Values = Record<string, unknown>;

/** Something only the server can do, such as storing a file. */
export class NeedsConnectionError extends Error {
  constructor() {
    super('This needs a connection to your server');
    this.name = 'NeedsConnectionError';
  }
}

/**
 * Whether a change goes to the outbox. While changes to the trip are waiting,
 * later ones wait behind them, so that they reach the server in order.
 */
export const queuesChanges = async (tripId: string) => !isReachable() || (await hasPendingChanges(tripId));

const findRecord = async (tripId: string, collection: SyncedCollection, recordId: string) => {
  const saved = await getSavedTrip(tripId);
  if (!saved) throw new NotSavedError();
  if (collection === 'trips') return saved.trip as unknown as Values;
  const list = (saved[TRIP_PARTS[collection]] || []) as unknown as Values[];
  return list.find((record) => record.id === recordId);
};

const changed = () => {
  if (isReachable()) void syncChanges();
};

export const queueCreate = async <T>(
  tripId: string,
  collection: RecordCollection,
  values: Values,
  recordId?: string
) => {
  if (!(await getSavedTrip(tripId))) throw new NotSavedError();
  const id = recordId || newRecordId();
  await addChange({ tripId, collection, recordId: id, action: 'create', data: editableValues(values) });
  changed();
  return (await findRecord(tripId, collection, id)) as T;
};

export const queueUpdate = async <T>(
  tripId: string,
  collection: SyncedCollection,
  recordId: string,
  values: Values
) => {
  const current = await findRecord(tripId, collection, recordId);
  if (!current) throw new NotSavedError();
  const fields = changedFields(current, values);
  if (Object.keys(fields).length > 0) {
    await addChange({ tripId, collection, recordId, action: 'update', fields });
    changed();
  }
  return (await findRecord(tripId, collection, recordId)) as T;
};

export const queueDelete = async (tripId: string, collection: RecordCollection, recordId: string) => {
  const current = await findRecord(tripId, collection, recordId);
  if (!current) return;
  await addChange({ tripId, collection, recordId, action: 'delete', seen: editableValues(current) });
  changed();
};

/**
 * Sends a change to the server, or queues it when the server cannot be
 * reached. Only for changes that can safely be made twice, in case the server
 * got the first attempt but its answer was lost.
 */
export const writeOrQueue = async <T>(tripId: string, live: () => Promise<T>, queued: () => Promise<T>) => {
  if (await queuesChanges(tripId)) return queued();
  try {
    return await live();
  } catch (error) {
    if (!isUnreachableError(error)) throw error;
    void checkServer();
    return queued();
  }
};

/** Like writeOrQueue, for changes that must not be retried as a queued change. */
export const writeOrQueueOnce = async <T>(tripId: string, live: () => Promise<T>, queued: () => Promise<T>) => {
  if (await queuesChanges(tripId)) return queued();
  try {
    return await live();
  } catch (error) {
    if (isUnreachableError(error)) void checkServer();
    throw error;
  }
};
