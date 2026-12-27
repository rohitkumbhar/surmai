/**
 * Changes made on this device that the server does not have yet, kept in the
 * order they were made, and the ones the server could not apply.
 *
 * Until a change is sent, it is shown by applying it to the saved copy of the
 * trip, so that the saved copy itself can be replaced by a fresh download
 * without losing anything.
 */
import { useSyncExternalStore } from 'react';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { outdatedZones } from '@src/lib/bookingZones.ts';
import { storeGet, storeSet } from '@src/lib/offline/store.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';

/** Where records of each collection are kept in a saved trip. */
export const TRIP_PARTS = {
  trip_expenses: 'expenses',
  transportations: 'transportations',
  lodgings: 'lodgings',
  activities: 'activities',
  trip_list_items: 'listItems',
  trip_journal: 'journal',
} as const;

export type RecordCollection = keyof typeof TRIP_PARTS;
export type SyncedCollection = RecordCollection | 'trips';

type Values = Record<string, unknown>;
export type FieldChange = { old: unknown; new: unknown };

export type Change = {
  id: string;
  tripId: string;
  collection: SyncedCollection;
  recordId: string;
  action: 'create' | 'update' | 'delete';
  /** The new record, for a create */
  data?: Values;
  /** Each changed field with the value seen before and the new one, for an update */
  fields?: Record<string, FieldChange>;
  /** The record as it was last seen, for a delete */
  seen?: Values;
  createdAt: number;
  /**
   * When a tab took the change to send it. Kept with the change, not in the
   * tab, so that no tab folds a new edit into a change another tab is sending.
   */
  sendingSince?: number;
  /** Sends that failed without the server answering for the change */
  attempts?: number;
};

export type ConflictField = { field: string; old?: unknown; mine?: unknown; theirs?: unknown };

/** A change the server did not apply, for the user to resolve. */
export type Conflict = {
  id: string;
  change: Change;
  /** conflict: someone else changed or deleted the record. rejected: the server refused the change. */
  status: 'conflict' | 'rejected';
  fields: ConflictField[];
  /** The record was deleted on the server */
  deleted?: boolean;
  /** The record as this device last had it, to bring a deleted record back */
  mine?: Values;
  /** The record as the server has it now */
  theirs?: Values;
  message?: string;
  /**
   * For a rejected change. refused: the server refused this change.
   * trip-gone: the trip was deleted, or this user can no longer edit it.
   * failed: sending kept failing without an answer for the change.
   */
  reason?: 'refused' | 'trip-gone' | 'failed';
};

/** Sends that fail without an answer for the change before it is given to the user to review. */
export const MAX_ATTEMPTS = 5;

/** Fields the server sets, which a device never sends. */
const SERVER_FIELDS = new Set([
  'id',
  'trip',
  'created',
  'updated',
  'collectionId',
  'collectionName',
  'expand',
  'canUpdate',
  'attachments',
  'authorName',
]);

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A record id in the form PocketBase uses, chosen here so that a retry cannot create a duplicate. */
export const newRecordId = () => {
  // Bytes from 252 up are skipped, so that every character is as likely
  const usable = 256 - (256 % ID_ALPHABET.length);
  let id = '';
  while (id.length < 15) {
    for (const byte of crypto.getRandomValues(new Uint8Array(15))) {
      if (byte < usable && id.length < 15) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }
  }
  return id;
};

const DATE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const canonical = (value: unknown): unknown => {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value)) return value.length === 0 ? null : value.map(canonical);
  if (typeof value === 'string' && DATE.test(value)) {
    const time = new Date(value.replace(' ', 'T'));
    return Number.isNaN(time.getTime()) ? value : time.toISOString();
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Values).filter(([, inner]) => inner !== undefined);
    return Object.fromEntries(
      entries.sort(([a], [b]) => a.localeCompare(b)).map(([key, inner]) => [key, canonical(inner)])
    );
  }
  return value;
};

/** Compares as the server does: empty values are alike, and so are two spellings of the same time. */
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** The fields of a record a device may change. */
export const editableValues = (record: Values) => {
  return Object.fromEntries(
    Object.entries(record).filter(([key, value]) => !SERVER_FIELDS.has(key) && value !== undefined)
  );
};

/** The fields in values that differ from the record, with both values. */
export const changedFields = (record: Values, values: Values) => {
  const fields: Record<string, FieldChange> = {};
  for (const [key, value] of Object.entries(editableValues(values))) {
    if (!sameValue(record[key], value)) {
      fields[key] = { old: record[key] ?? null, new: value };
    }
  }
  return fields;
};

const sameRecord = (a: Change, b: Change) =>
  a.tripId === b.tripId && a.collection === b.collection && a.recordId === b.recordId;

/**
 * Adds a change, folded into the one already waiting for the same record so
 * that the server sees one change per record and a conflict is reported once.
 * A change being sent is left alone: the new one goes after it.
 */
export const queueChange = (outbox: Change[], change: Change): Change[] => {
  const index = outbox.findLastIndex((entry) => sameRecord(entry, change));
  const previous = index >= 0 ? outbox[index] : undefined;
  if (!previous || previous.sendingSince || previous.action === 'delete') {
    if (change.action === 'update' && Object.keys(change.fields || {}).length === 0) return outbox;
    return [...outbox, change];
  }

  const replace = (merged: Change | undefined) => {
    const next = [...outbox];
    if (merged) next.splice(index, 1, merged);
    else next.splice(index, 1);
    return next;
  };

  if (previous.action === 'create') {
    if (change.action === 'delete') return replace(undefined);
    const values = Object.fromEntries(Object.entries(change.fields || {}).map(([key, field]) => [key, field.new]));
    return replace({ ...previous, data: { ...previous.data, ...values } });
  }

  // The previous change is an update: keep the value the server had before it
  const before = previous.fields || {};
  if (change.action === 'delete') {
    const seen = { ...change.seen };
    for (const [key, field] of Object.entries(before)) seen[key] = field.old;
    return replace({ ...change, id: previous.id, seen });
  }

  const fields = { ...before };
  for (const [key, field] of Object.entries(change.fields || {})) {
    fields[key] = { old: key in before ? before[key].old : field.old, new: field.new };
    // Changed back to what the server has
    if (sameValue(fields[key].old, fields[key].new)) delete fields[key];
  }
  return replace(Object.keys(fields).length > 0 ? { ...previous, fields } : undefined);
};

const newValues = (change: Change) => {
  return Object.fromEntries(Object.entries(change.fields || {}).map(([key, field]) => [key, field.new]));
};

const position = (value: Values) => Number(value.position) || 0;

const time = (value: unknown) => {
  const parsed = typeof value === 'string' && value ? Date.parse(value.replace(' ', 'T')) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
};

/** The order the server lists each kind of record in. */
const ORDER: Record<RecordCollection, (a: Values, b: Values) => number> = {
  trip_expenses: (a, b) => time(b.occurredOn) - time(a.occurredOn) || time(b.created) - time(a.created),
  transportations: (a, b) => time(a.departureTime) - time(b.departureTime),
  lodgings: (a, b) => time(a.startDate) - time(b.startDate),
  activities: (a, b) => time(a.startDate) - time(b.startDate),
  trip_list_items: (a, b) => position(a) - position(b) || time(a.created) - time(b.created),
  trip_journal: (a, b) => time(a.day) - time(b.day) || time(a.created) - time(b.created),
};

/** Puts records in the order the server lists them in. */
export const sortRecords = (collection: RecordCollection, records: Values[]) => records.sort(ORDER[collection]);

/** The saved trip with the changes not yet sent applied to it. */
export const applyChanges = (saved: SavedTrip, changes: Change[]): SavedTrip => {
  const pending = changes.filter((change) => change.tripId === saved.trip.id);
  if (pending.length === 0) return saved;

  const result = { ...saved, trip: { ...saved.trip } };
  const lists = result as unknown as Record<string, Values[]>;
  const touched = new Set<RecordCollection>();

  for (const change of pending) {
    if (change.collection === 'trips') {
      if (change.action === 'update') Object.assign(result.trip, newValues(change));
      continue;
    }

    const part = TRIP_PARTS[change.collection];
    const list = [...(lists[part] || [])];
    const index = list.findIndex((record) => record.id === change.recordId);
    const stamp = new Date(change.createdAt).toISOString().replace('T', ' ');

    if (change.action === 'create' && index < 0) {
      list.push({
        collectionName: change.collection,
        created: stamp,
        updated: stamp,
        ...change.data,
        id: change.recordId,
        trip: change.tripId,
      });
    } else if (change.action === 'update' && index >= 0) {
      const values = newValues(change);
      list[index] = { ...list[index], ...outdatedZones(list[index], values), ...values, updated: stamp };
    } else if (change.action === 'delete' && index >= 0) {
      list.splice(index, 1);
    }

    lists[part] = list;
    touched.add(change.collection);
  }

  for (const collection of touched) {
    sortRecords(collection, lists[TRIP_PARTS[collection]]);
  }
  return result;
};

const listeners = new Set<() => void>();
let snapshot: { outbox: Change[]; conflicts: Conflict[] } = { outbox: [], conflicts: [] };

const outboxKey = () => `${pb.authStore.record?.id}/outbox`;
const conflictsKey = () => `${pb.authStore.record?.id}/conflicts`;

export const getOutbox = async () => (pb.authStore.record?.id ? (await storeGet<Change[]>(outboxKey())) || [] : []);

export const getConflicts = async () =>
  pb.authStore.record?.id ? (await storeGet<Conflict[]>(conflictsKey())) || [] : [];

// Other tabs of the app share the outbox, and are told when it changes
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('surmai-outbox');

const publish = async ({ tell = false } = {}) => {
  snapshot = { outbox: await getOutbox(), conflicts: await getConflicts() };
  listeners.forEach((listener) => listener());
  if (tell) channel?.postMessage('changed');
};

if (channel) channel.onmessage = () => void publish();

/** Re-reads the outbox, for example after signing in as someone else. */
export const reloadOutbox = () => publish();

export const subscribeOutbox = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// Changes are read, changed and written back one at a time
let queue: Promise<unknown> = Promise.resolve();
const serially = <T>(task: () => Promise<T>) => {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
};

/**
 * Runs a read, change and write of the outbox while no other tab of the app
 * runs one, so that neither overwrites what the other wrote.
 */
const withOutbox = <T>(task: () => Promise<T>): Promise<T> => {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('surmai-outbox', task) : serially(task);
};

const writeOutbox = (changes: Change[]) => storeSet(outboxKey(), changes);

export const addChange = (change: Omit<Change, 'id' | 'createdAt'>) =>
  withOutbox(async () => {
    const entry: Change = { ...change, id: newRecordId(), createdAt: Date.now() };
    await writeOutbox(queueChange(await getOutbox(), entry));
    await publish({ tell: true });
    return entry;
  });

/** The oldest changes of a trip, marked as being sent until settled or released. */
export const takeChanges = (tripId: string, limit: number) =>
  withOutbox(async () => {
    const outbox = await getOutbox();
    const taken = outbox.filter((change) => change.tripId === tripId && !change.sendingSince).slice(0, limit);
    const ids = new Set(taken.map((change) => change.id));
    const now = Date.now();
    await writeOutbox(outbox.map((change) => (ids.has(change.id) ? { ...change, sendingSince: now } : change)));
    return taken;
  });

const withoutMarks = ({ sendingSince: _sending, attempts: _attempts, ...change }: Change): Change => change;

/**
 * Makes changes taken to send available again. With a failure, which is a
 * send that failed without the server answering for these changes, a change
 * that failed MAX_ATTEMPTS times goes to the user to review instead, so that
 * one change the server keeps refusing does not hold back the trip for good.
 */
export const releaseChanges = (ids: string[], failure?: string) =>
  withOutbox(async () => {
    const released = new Set(ids);
    const kept: Change[] = [];
    const givenUp: Conflict[] = [];
    for (const change of await getOutbox()) {
      if (!released.has(change.id)) {
        kept.push(change);
        continue;
      }
      const { sendingSince: _sending, ...rest } = change;
      const attempts = (change.attempts || 0) + (failure ? 1 : 0);
      if (failure && attempts >= MAX_ATTEMPTS) {
        givenUp.push({
          id: change.id,
          change: withoutMarks(change),
          status: 'rejected',
          reason: 'failed',
          fields: [],
          message: failure,
        });
      } else {
        kept.push(failure ? { ...rest, attempts } : rest);
      }
    }
    await writeOutbox(kept);
    if (givenUp.length > 0) await storeSet(conflictsKey(), [...(await getConflicts()), ...givenUp]);
    await publish({ tell: givenUp.length > 0 });
    return givenUp.length;
  });

/**
 * Makes changes another tab took to send available again, when that tab can no
 * longer be sending them, for example because it was closed while sending.
 */
export const releaseAbandoned = (olderThanMs: number) =>
  withOutbox(async () => {
    const before = Date.now() - olderThanMs;
    const outbox = await getOutbox();
    if (!outbox.some((change) => change.sendingSince && change.sendingSince <= before)) return;
    await writeOutbox(
      outbox.map((change) => {
        if (!change.sendingSince || change.sendingSince > before) return change;
        const { sendingSince: _sending, ...rest } = change;
        return rest;
      })
    );
  });

/** Takes sent changes out of the outbox, and keeps the ones the server could not apply. */
export const settleChanges = (sent: string[], conflicts: Conflict[] = []) =>
  withOutbox(async () => {
    const done = new Set(sent);
    await writeOutbox((await getOutbox()).filter((change) => !done.has(change.id)));
    if (conflicts.length > 0) {
      await storeSet(conflictsKey(), [
        ...(await getConflicts()),
        ...conflicts.map((conflict) => ({ ...conflict, change: withoutMarks(conflict.change) })),
      ]);
    }
    await publish({ tell: true });
  });

export const removeConflict = (conflictId: string) =>
  withOutbox(async () => {
    await storeSet(
      conflictsKey(),
      (await getConflicts()).filter((conflict) => conflict.id !== conflictId)
    );
    await publish({ tell: true });
  });

/** Puts a change the server did not apply back in the outbox, to send it again. */
export const requeueConflict = (conflict: Conflict) =>
  withOutbox(async () => {
    const entry: Change = { ...withoutMarks(conflict.change), id: newRecordId(), createdAt: Date.now() };
    await writeOutbox(queueChange(await getOutbox(), entry));
    await storeSet(
      conflictsKey(),
      (await getConflicts()).filter((found) => found.id !== conflict.id)
    );
    await publish({ tell: true });
  });

export const hasPendingChanges = async (tripId?: string) => {
  return (await getOutbox()).some((change) => !tripId || change.tripId === tripId);
};

const getSnapshot = () => snapshot;

export const useOutbox = () => useSyncExternalStore(subscribeOutbox, getSnapshot);

/** Ids of records of a trip that have changes not yet on the server. */
export const usePendingRecordIds = (tripId: string) => {
  const { outbox } = useOutbox();
  return new Set(outbox.filter((change) => change.tripId === tripId).map((change) => change.recordId));
};

void publish();
