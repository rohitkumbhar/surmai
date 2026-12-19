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
import { storeGet, storeSet } from '@src/lib/offline/store.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';

/** Where records of each collection are kept in a saved trip. */
export const TRIP_PARTS = {
  trip_expenses: 'expenses',
  transportations: 'transportations',
  lodgings: 'lodgings',
  activities: 'activities',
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
};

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
]);

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A record id in the form PocketBase uses, chosen here so that a retry cannot create a duplicate. */
export const newRecordId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('');
};

const DATE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;

const canonical = (value: unknown): unknown => {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value)) return value.length === 0 ? null : value.map(canonical);
  if (typeof value === 'string' && DATE.test(value)) return new Date(value.replace(' ', 'T')).toISOString();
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
 * Changes being sent (locked) are left alone.
 */
export const queueChange = (outbox: Change[], change: Change, locked: Set<string> = new Set()): Change[] => {
  const index = outbox.findLastIndex((entry) => sameRecord(entry, change));
  const previous = index >= 0 ? outbox[index] : undefined;
  if (!previous || locked.has(previous.id) || previous.action === 'delete') {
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
      list[index] = { ...list[index], ...newValues(change), updated: stamp };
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

const publish = async () => {
  snapshot = { outbox: await getOutbox(), conflicts: await getConflicts() };
  listeners.forEach((listener) => listener());
};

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

/** Changes being sent to the server, which a new change must not be folded into. */
export const inFlight = new Set<string>();

export const addChange = (change: Omit<Change, 'id' | 'createdAt'>) =>
  serially(async () => {
    const entry: Change = { ...change, id: newRecordId(), createdAt: Date.now() };
    await storeSet(outboxKey(), queueChange(await getOutbox(), entry, inFlight));
    await publish();
    return entry;
  });

/** The oldest changes of a trip, which stay as they are until settled or released. */
export const takeChanges = (tripId: string, limit: number) =>
  serially(async () => {
    const changes = (await getOutbox()).filter((change) => change.tripId === tripId && !inFlight.has(change.id));
    const taken = changes.slice(0, limit);
    taken.forEach((change) => inFlight.add(change.id));
    return taken;
  });

export const releaseChanges = (ids: string[]) =>
  serially(async () => {
    ids.forEach((id) => inFlight.delete(id));
  });

/** Takes sent changes out of the outbox, and keeps the ones the server could not apply. */
export const settleChanges = (sent: string[], conflicts: Conflict[] = []) =>
  serially(async () => {
    const done = new Set(sent);
    sent.forEach((id) => inFlight.delete(id));
    await storeSet(
      outboxKey(),
      (await getOutbox()).filter((change) => !done.has(change.id))
    );
    if (conflicts.length > 0) {
      await storeSet(conflictsKey(), [...(await getConflicts()), ...conflicts]);
    }
    await publish();
  });

export const removeConflict = (conflictId: string) =>
  serially(async () => {
    await storeSet(
      conflictsKey(),
      (await getConflicts()).filter((conflict) => conflict.id !== conflictId)
    );
    await publish();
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
