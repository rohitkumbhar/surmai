/**
 * Sends changes made on this device to the server, while the app is open. The
 * Background Sync API would also work with the app closed, but Safari lacks it.
 */
import { useSyncExternalStore } from 'react';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { isReachable, setReachable } from '@src/lib/offline/connectivity.ts';
import {
  addChange,
  editableValues,
  getOutbox,
  releaseAbandoned,
  releaseChanges,
  removeConflict,
  requeueConflict,
  settleChanges,
  sortRecords,
  takeChanges,
  TRIP_PARTS,
} from '@src/lib/offline/outbox.ts';
import { isUnreachableError } from '@src/lib/offline/readWithFallback.ts';
import { getServerCopy, updateServerCopy } from '@src/lib/offline/savedData.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';
import { withTripLock } from '@src/lib/offline/tripLock.ts';

import type { Change, Conflict, ConflictField } from '@src/lib/offline/outbox.ts';
import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { ClientResponseError } from 'pocketbase';

type Values = Record<string, unknown>;

type SyncResult = {
  id: string;
  status: 'applied' | 'conflict' | 'rejected';
  conflicts?: ConflictField[];
  deleted?: boolean;
  message?: string;
  record?: Values;
};

export type SyncState = {
  syncing: boolean;
  /** The session expired, so nothing can be sent until the user signs in again */
  needsSignIn: boolean;
  error?: string;
};

const BATCH_SIZE = 100;

/** Without locks, how long until a change marked as being sent counts as abandoned. */
const ABANDONED_MS = 10 * 60_000;

let state: SyncState = { syncing: false, needsSignIn: false };
const listeners = new Set<() => void>();
const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

export const getSyncState = () => state;

export const subscribeSyncState = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useSyncState = () => useSyncExternalStore(subscribeSyncState, () => state);

/** The server can no longer be asked about this trip, so its changes cannot be sent. */
class TripGoneError extends Error {}

const toRequest = ({ id, collection, recordId, action, data, fields, seen }: Change) => ({
  id,
  collection,
  recordId,
  action,
  data,
  fields,
  seen,
});

const newValues = (change: Change) =>
  Object.fromEntries(Object.entries(change.fields || {}).map(([key, field]) => [key, field.new]));

const findRecord = (saved: SavedTrip | undefined, change: Change): Values | undefined => {
  if (!saved) return undefined;
  if (change.collection === 'trips') return saved.trip as unknown as Values;
  const list = (saved[TRIP_PARTS[change.collection]] || []) as unknown as Values[];
  return list.find((record) => record.id === change.recordId);
};

/** The server copy with what the server answered applied, so it shows the changes just sent. */
const applyResults = (saved: SavedTrip, sent: Change[], results: Map<string, SyncResult>): SavedTrip => {
  const next = { ...saved };
  const lists = next as unknown as Record<string, Values[]>;
  for (const change of sent) {
    const result = results.get(change.id);
    if (!result) continue;

    if (change.collection === 'trips') {
      if (result.record) next.trip = { ...next.trip, ...result.record, canUpdate: next.trip.canUpdate };
      continue;
    }

    const part = TRIP_PARTS[change.collection];
    const list = (lists[part] || []).filter((record) => record.id !== change.recordId);
    if (result.record) list.push(result.record);
    lists[part] = sortRecords(change.collection, list);

    // The server's totals no longer match. The trip is saved again right
    // after; if that fails, totals show as unavailable rather than out of date.
    if (change.collection === 'trip_expenses' && result.status === 'applied') delete next.expenseSummary;
  }
  return next;
};

const toConflict = (change: Change, result: SyncResult, before: SavedTrip | undefined): Conflict => {
  const local = findRecord(before, change);
  return {
    id: change.id,
    change,
    status: result.status === 'rejected' ? 'rejected' : 'conflict',
    reason: result.status === 'rejected' ? 'refused' : undefined,
    fields: result.conflicts || [],
    deleted: result.deleted,
    mine: change.action === 'update' ? { ...local, ...newValues(change) } : change.data,
    theirs: result.record,
    message: result.message,
  };
};

const sendBatch = async (tripId: string, batch: Change[]) => {
  let response: { results: SyncResult[] };
  try {
    response = await pb.send(`/api/surmai/trip/${tripId}/sync`, {
      method: 'POST',
      body: { changes: batch.map(toRequest) },
    });
  } catch (error) {
    const status = (error as ClientResponseError).status;
    // Deleted, or no longer shared with this user, or now read-only
    if (status === 404 || status === 403) {
      throw new TripGoneError(String((error as ClientResponseError).response?.message || ''));
    }
    throw error;
  }

  const results = new Map(response.results.map((result) => [result.id, result]));
  const before = await getServerCopy(tripId);
  await updateServerCopy(tripId, (saved) => applyResults(saved, batch, results));

  const done = batch.filter((change) => results.has(change.id));
  if (done.length === 0) throw new Error('The server did not answer for any of the changes');
  const conflicts = done
    .filter((change) => results.get(change.id)?.status !== 'applied')
    .map((change) => toConflict(change, results.get(change.id) as SyncResult, before));
  await settleChanges(
    done.map((change) => change.id),
    conflicts
  );
  // Anything the server did not answer for is sent again next time
  await releaseChanges(batch.map((change) => change.id));
};

const syncTrip = async (tripId: string) => {
  for (;;) {
    const sent = await withTripLock(tripId, async () => {
      const batch = await takeChanges(tripId, BATCH_SIZE);
      if (batch.length === 0) return false;
      const ids = batch.map((change) => change.id);
      try {
        await sendBatch(tripId, batch);
      } catch (error) {
        if (error instanceof TripGoneError) {
          // Kept for the user to send again, for example once they can edit the trip again
          await settleChanges(
            ids,
            batch.map((change) => ({
              id: change.id,
              change,
              status: 'rejected',
              reason: 'trip-gone',
              fields: [],
              message: error.message,
            }))
          );
          return true;
        }
        const status = (error as ClientResponseError).status;
        if (isUnreachableError(error) || status === 401) {
          await releaseChanges(ids);
        } else {
          // Counted, so that a batch the server keeps failing on goes to the user to review
          const message = [status, (error as Error).message].filter(Boolean).join(': ');
          await releaseChanges(ids, message || 'Unknown error');
        }
        throw error;
      }
      return true;
    });
    if (!sent) return;
  }
};

const syncOnce = async () => {
  const outbox = await getOutbox();
  if (outbox.length === 0) {
    setState({ needsSignIn: false, error: undefined });
    return;
  }
  if (!pb.authStore.isValid) {
    setState({ needsSignIn: true });
    return;
  }

  setState({ syncing: true });
  try {
    // With locks, no other tab is sending now, so a change still marked as
    // being sent was left by a tab that closed while sending it
    await releaseAbandoned(globalThis.navigator?.locks ? 0 : ABANDONED_MS);
    for (const tripId of new Set(outbox.map((change) => change.tripId))) {
      await syncTrip(tripId);
      // Also brings in what others changed meanwhile
      saveTrip(tripId).catch((error) => console.log('Could not refresh the saved trip', tripId, error));
    }
    setState({ needsSignIn: false, error: undefined });
  } catch (error) {
    if (isUnreachableError(error)) {
      setReachable(false);
    } else if ((error as ClientResponseError).status === 401) {
      setState({ needsSignIn: true });
    } else {
      console.log('Could not send changes', error);
      setState({ error: String((error as Error).message || error) });
    }
  } finally {
    setState({ syncing: false });
  }
};

let running: Promise<void> | undefined;
let again = false;

/** Sends every change waiting on this device. A call made while sending sends again afterwards. */
export const syncChanges = (): Promise<void> => {
  if (running) {
    again = true;
    return running;
  }

  const run = async () => {
    do {
      again = false;
      // Another tab of the app may be sending the same changes
      if (globalThis.navigator?.locks) {
        await navigator.locks.request('surmai-sync', syncOnce);
      } else {
        await syncOnce();
      }
    } while (again && isReachable());
  };

  running = run().finally(() => {
    running = undefined;
  });
  return running;
};

/** Drops a change the server could not apply. */
export const keepTheirs = (conflict: Conflict) => removeConflict(conflict.id);

/** Sends a change the server did not accept again, as it was. */
export const tryAgain = async (conflict: Conflict) => {
  await requeueConflict(conflict);
  if (isReachable()) void syncChanges();
};

/** Sends a change again over what the server has now. */
export const keepMine = async (conflict: Conflict) => {
  const { tripId, collection, recordId, action } = conflict.change;

  if (conflict.status === 'conflict') {
    if (action === 'update' && conflict.deleted) {
      // Brings the record back as this device had it
      await addChange({ tripId, collection, recordId, action: 'create', data: editableValues(conflict.mine || {}) });
    } else if (action === 'update') {
      const fields = Object.fromEntries(
        conflict.fields.map((field) => [field.field, { old: field.theirs ?? null, new: field.mine }])
      );
      await addChange({ tripId, collection, recordId, action: 'update', fields });
    } else if (action === 'delete') {
      await addChange({ tripId, collection, recordId, action: 'delete', seen: editableValues(conflict.theirs || {}) });
    }
  }

  await removeConflict(conflict.id);
  if (isReachable()) void syncChanges();
};
