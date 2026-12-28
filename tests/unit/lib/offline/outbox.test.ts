import { ClientResponseError } from 'pocketbase';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase.ts';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase.ts', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
}));

const outbox = await import('@src/lib/offline/outbox.ts');
const { setReachable } = await import('@src/lib/offline/connectivity.ts');
const { clearSavedData, getServerCopy, getSavedTrip, putSavedTrip } = await import('@src/lib/offline/savedData.ts');
const { getSyncState, keepMine, keepTheirs, syncChanges, tryAgain } = await import('@src/lib/offline/upload.ts');
const { createExpense, deleteExpense, listExpenses, updateExpense } =
  await import('@src/lib/api/pocketbase/expenses.ts');
const { saveTransportation } = await import('@src/lib/api/pocketbase/save_entity.ts');
const { createJournalNote, deleteJournalNote, listTripJournal, updateJournalNote } =
  await import('@src/lib/api/pocketbase/journal');
const { createListItem, deleteListItem, listTripListItems, updateListItem } =
  await import('@src/lib/api/pocketbase/list_items.ts');
const { saveTripNotes } = await import('@src/lib/api/pocketbase/trips.ts');
const { storeGet, storeSet } = await import('@src/lib/offline/store.ts');

import type { Change } from '@src/lib/offline/outbox.ts';
import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { Expense, Trip } from '@src/types/trips.ts';

const { applyChanges, changedFields, getConflicts, getOutbox, queueChange, sameValue } = outbox;

const change = (overrides: Partial<Change>): Change => ({
  id: overrides.id || Math.random().toString(36),
  tripId: 't1',
  collection: 'trip_expenses',
  recordId: 'e1',
  action: 'update',
  createdAt: 1,
  ...overrides,
});

const taxi = {
  id: 'e1',
  trip: 't1',
  name: 'Taxi',
  cost: { value: 25, currency: 'EUR' },
  occurredOn: '2026-06-02 00:00:00.000Z',
  category: 'transportation',
  created: '2026-06-01 10:00:00.000Z',
  updated: '2026-06-01 10:00:00.000Z',
  collectionId: 'c',
  collectionName: 'trip_expenses',
} as unknown as Expense;

const savedTrip = (expenses: Expense[] = [taxi]) =>
  ({
    savedAt: 1,
    trip: { id: 't1', name: 'Paris', notes: 'Old notes', canUpdate: true } as unknown as Trip,
    transportations: [],
    lodgings: [],
    activities: [],
    expenses,
    attachments: [],
    travellers: [],
    collaborators: [],
    files: [],
    missingFiles: 0,
  }) as SavedTrip;

const noResponse = () => Promise.reject(new ClientResponseError({ status: 0 }));

/** Answers sync requests as the server would when everything applies. */
const serverApplies = () =>
  client.pb.send.mockImplementation(async (_url: string, options: { body: { changes: Change[] } }) => ({
    results: options.body.changes.map((sent) => ({
      id: sent.id,
      status: 'applied',
      record:
        sent.action === 'delete'
          ? undefined
          : {
              ...taxi,
              ...sent.data,
              ...Object.fromEntries(Object.entries(sent.fields || {}).map(([key, field]) => [key, field.new])),
              id: sent.recordId,
              trip: 't1',
              collectionName: sent.collection,
            },
    })),
  }));

/** The changes sent in a sync request. Saving the trip afterwards also asks the server for other things. */
const sentChanges = (call = 0) => {
  const calls = client.pb.send.mock.calls as unknown as [string, { body: { changes: Change[] } }][];
  return calls.filter(([url]) => url.endsWith('/sync'))[call][1].body.changes;
};

beforeEach(async () => {
  client.reset();
  client.pb.authStore.isValid = true;
  client.pb.authStore.record = { id: 'u' };
  setReachable(true);
  await clearSavedData();
  await putSavedTrip(savedTrip());
});

afterEach(() => setReachable(true));

describe('comparing values', () => {
  it('treats empty values and two spellings of a time as the same', () => {
    expect(sameValue(undefined, '')).toBe(true);
    expect(sameValue(null, [])).toBe(true);
    expect(sameValue('2026-06-02 00:00:00.000Z', '2026-06-02T00:00:00Z')).toBe(true);
    expect(sameValue('2026-06-02 02:00:00+02:00', '2026-06-02T00:00:00Z')).toBe(true);
    expect(sameValue({ value: 1, currency: 'EUR' }, { currency: 'EUR', value: 1 })).toBe(true);
    expect(sameValue('a', 'b')).toBe(false);
  });

  it('chooses record ids in the form PocketBase uses', () => {
    const ids = Array.from({ length: 200 }, () => outbox.newRecordId());
    expect(ids.every((id) => /^[a-z0-9]{15}$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('lists only the fields that changed, with the value before', () => {
    const fields = changedFields(taxi, {
      name: 'Taxi',
      occurredOn: '2026-06-02T00:00:00Z',
      category: 'other',
      trip: 'someone-else',
      notes: undefined,
    });
    expect(fields).toEqual({ category: { old: 'transportation', new: 'other' } });
  });
});

describe('queueChange', () => {
  it('keeps changes to different records in order', () => {
    const first = change({ recordId: 'a', action: 'create', data: {} });
    const second = change({ recordId: 'b', action: 'create', data: {} });
    expect(queueChange(queueChange([], first), second)).toEqual([first, second]);
  });

  it('folds edits of a new record into its create', () => {
    const create = change({ action: 'create', data: { name: 'Taxi', category: 'food' } });
    const update = change({ fields: { name: { old: 'Taxi', new: 'Bus' } } });
    expect(queueChange([create], update)).toEqual([{ ...create, data: { name: 'Bus', category: 'food' } }]);
  });

  it('drops a new record that is deleted before it was sent', () => {
    const create = change({ action: 'create', data: {} });
    const other = change({ recordId: 'b', action: 'create', data: {} });
    expect(queueChange([create, other], change({ action: 'delete', seen: {} }))).toEqual([other]);
  });

  it('keeps the value the server had through several edits', () => {
    const first = change({ fields: { name: { old: 'Taxi', new: 'Bus' } } });
    const second = change({ fields: { name: { old: 'Bus', new: 'Tram' }, category: { old: 'a', new: 'b' } } });
    expect(queueChange([first], second)[0].fields).toEqual({
      name: { old: 'Taxi', new: 'Tram' },
      category: { old: 'a', new: 'b' },
    });
  });

  it('drops an edit that was changed back', () => {
    const first = change({ fields: { name: { old: 'Taxi', new: 'Bus' } } });
    expect(queueChange([first], change({ fields: { name: { old: 'Bus', new: 'Taxi' } } }))).toEqual([]);
  });

  it('turns an edit then a delete into a delete of the record the server has', () => {
    const update = change({ fields: { name: { old: 'Taxi', new: 'Bus' } } });
    const remove = change({ action: 'delete', seen: { name: 'Bus', category: 'food' } });
    const [merged] = queueChange([update], remove);
    expect(merged).toMatchObject({ id: update.id, action: 'delete', seen: { name: 'Taxi', category: 'food' } });
  });

  it('leaves a change being sent alone', () => {
    const sending = change({ fields: { name: { old: 'Taxi', new: 'Bus' } }, sendingSince: 1 });
    const next = change({ fields: { name: { old: 'Bus', new: 'Tram' } } });
    expect(queueChange([sending], next)).toEqual([sending, next]);
  });
});

describe('several tabs', () => {
  const create = {
    tripId: 't1',
    collection: 'trip_expenses' as const,
    recordId: 'e9',
    action: 'create' as const,
    data: { name: 'Taxi', cost: { value: 25, currency: 'EUR' } },
  };

  it('keeps an edit made while another tab sends the record it changes', async () => {
    const sent = await outbox.addChange(create);
    // One tab takes the create to send it; the mark is stored, so every tab sees it
    expect((await outbox.takeChanges('t1', 100)).map((taken) => taken.id)).toEqual([sent.id]);
    expect((await getOutbox())[0].sendingSince).toEqual(expect.any(Number));

    // Another tab, or this one, corrects the cost meanwhile
    const edit = await outbox.addChange({
      tripId: 't1',
      collection: 'trip_expenses',
      recordId: 'e9',
      action: 'update',
      fields: { cost: { old: { value: 25, currency: 'EUR' }, new: { value: 40, currency: 'EUR' } } },
    });

    // The server applies the create as it was sent, and the edit is still there to send
    await outbox.settleChanges([sent.id]);
    const left = await getOutbox();
    expect(left.map((entry) => entry.id)).toEqual([edit.id]);
    expect(left[0].fields?.cost.new).toEqual({ value: 40, currency: 'EUR' });
  });

  it('reads and writes the outbox under a lock shared by the tabs', async () => {
    const request = vi.fn((_name: string, task: () => Promise<unknown>) => task());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    try {
      await outbox.addChange(create);
      await outbox.takeChanges('t1', 100);
      await outbox.releaseChanges([]);
      await outbox.settleChanges([]);
      await outbox.removeConflict('none');
      expect(request.mock.calls.map(([name]) => name)).toEqual(Array(5).fill('surmai-outbox'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends changes again that a closed tab was sending', async () => {
    await outbox.addChange(create);
    await outbox.takeChanges('t1', 100);
    expect(await outbox.takeChanges('t1', 100)).toEqual([]);

    await outbox.releaseAbandoned(60_000);
    expect(await outbox.takeChanges('t1', 100)).toEqual([]);
    await outbox.releaseAbandoned(0);
    expect(await outbox.takeChanges('t1', 100)).toHaveLength(1);
  });
});

describe('applyChanges', () => {
  it('shows changes not yet sent in the saved trip, in the order the server lists them', () => {
    const saved = savedTrip();
    const result = applyChanges(saved, [
      change({ recordId: 'e2', action: 'create', data: { name: 'Lunch', occurredOn: '2026-06-03T00:00:00Z' } }),
      change({ fields: { name: { old: 'Taxi', new: 'Bus' } } }),
      change({ collection: 'trips', recordId: 't1', fields: { notes: { old: 'Old notes', new: 'New notes' } } }),
      change({ tripId: 'other', fields: { name: { old: 'Bus', new: 'Ignored' } } }),
    ]);

    expect(result.expenses.map((expense) => [expense.id, expense.name])).toEqual([
      ['e2', 'Lunch'],
      ['e1', 'Bus'],
    ]);
    expect(result.expenses[0].trip).toBe('t1');
    expect(result.trip.notes).toBe('New notes');
    // The server copy itself is left alone
    expect(saved.expenses[0].name).toBe('Taxi');
  });

  it('hides a deleted record', () => {
    expect(applyChanges(savedTrip(), [change({ action: 'delete', seen: {} })]).expenses).toEqual([]);
  });
});

describe('offline changes', () => {
  it('queues a new expense while offline, keeps it on the device and shows it', async () => {
    setReachable(false);
    const created = await createExpense({ name: 'Coffee', trip: 't1', cost: { value: 4, currency: 'EUR' } });

    expect(client.collection('trip_expenses').create).not.toHaveBeenCalled();
    expect(created).toMatchObject({ name: 'Coffee', trip: 't1' });
    expect(created.id).toMatch(/^[a-z0-9]{15}$/);

    const [queued] = await getOutbox();
    expect(queued).toMatchObject({ action: 'create', collection: 'trip_expenses', recordId: created.id });
    // Kept in the device store under the signed-in user, which is IndexedDB in a browser
    expect(await storeGet('u/outbox')).toHaveLength(1);

    const shown = await listExpenses('t1');
    expect(shown.map((expense) => expense.name)).toContain('Coffee');
  });

  it('reads a trip with changes waiting from this device, even with the server back', async () => {
    setReachable(false);
    await updateExpense('e1', { name: 'Bus', trip: 't1' });
    setReachable(true);
    client.pb.send.mockImplementation(noResponse);

    const shown = await listExpenses('t1');
    expect(shown[0].name).toBe('Bus');
    expect(client.collection('trip_expenses').getList).not.toHaveBeenCalled();
  });

  it('queues a change whose request got no answer, with the id it was sent with', async () => {
    client.collection('trip_expenses').create.mockImplementationOnce(noResponse);
    client.pb.send.mockImplementation(noResponse);

    const created = await createExpense({ name: 'Coffee', trip: 't1' });

    const sentId = (client.collection('trip_expenses').create.mock.calls[0][0] as { id: string }).id;
    expect(created.id).toBe(sentId);
    expect((await getOutbox())[0].recordId).toBe(sentId);
  });

  it('sends only the changed fields of an edit', async () => {
    setReachable(false);
    await updateExpense('e1', { ...taxi, name: 'Bus' });

    const [queued] = await getOutbox();
    expect(queued.fields).toEqual({ name: { old: 'Taxi', new: 'Bus' } });
  });

  it('queues a transportation and its expense the way the save route stores them', async () => {
    setReachable(false);
    await saveTransportation(
      't1',
      {
        entityData: { type: 'flight', origin: 'JFK', destination: 'CDG' },
        expense: {
          name: 'Flight',
          cost: { value: 300, currency: 'USD' },
          occurredOn: '',
          category: 'transportation',
          paidBy: 'tp1',
        },
      },
      []
    );

    const [expense, flight] = await getOutbox();
    expect(expense).toMatchObject({ action: 'create', collection: 'trip_expenses', data: { name: 'Flight', paidBy: 'tp1' } });
    expect(flight).toMatchObject({
      action: 'create',
      collection: 'transportations',
      data: { type: 'flight', expenseId: expense.recordId, attachmentReferences: [] },
    });
  });

  it('refuses files while offline', async () => {
    setReachable(false);
    const file = new File(['x'], 'ticket.pdf');
    await expect(saveTransportation('t1', { entityData: {} }, [file])).rejects.toThrow(/connection/);
    expect(await getOutbox()).toEqual([]);
  });
});

describe('the journal of a trip', () => {
  // savedTrip has no journal, as in a copy saved before there was one
  it('can be written in offline, day by day', async () => {
    setReachable(false);
    const second = await createJournalNote('t1', '2026-06-02', 'Rain');
    await createJournalNote('t1', '2026-06-01', 'Ramen');
    expect((await listTripJournal('t1')).map((note) => note.text)).toEqual(['Ramen', 'Rain']);
    expect(second).toMatchObject({ day: '2026-06-02 00:00:00.000Z', author: 'u' });

    await updateJournalNote('t1', second.id, 'Rain all day');
    const waiting = await getOutbox();
    expect(waiting).toHaveLength(2);
    expect(waiting[0]).toMatchObject({ collection: 'trip_journal', action: 'create', data: { text: 'Rain all day' } });

    await deleteJournalNote('t1', second.id);
    expect((await listTripJournal('t1')).map((note) => note.text)).toEqual(['Ramen']);
  });

  it('never sends the name of the author, which is for the server to set', async () => {
    const note = { id: 'n1', trip: 't1', author: 'u1', authorName: 'Ann', day: '2026-06-01 00:00:00.000Z', text: 'Hi' };
    client.collection('trip_journal').getFullList.mockResolvedValue([note]);
    await listTripJournal('t1');
    await vi.waitFor(async () => expect((await getServerCopy('t1'))?.journal).toEqual([note]));

    setReachable(false);
    await deleteJournalNote('t1', 'n1');
    expect((await getOutbox())[0].seen).toEqual({ author: 'u1', day: note.day, text: 'Hi' });
  });
});

describe('the lists of a trip', () => {
  const names = async () => (await listTripListItems('t1')).map((item) => item.name);

  // savedTrip has no listItems, as in a copy saved before there were lists
  it('can be changed offline, in a copy saved before there were lists', async () => {
    setReachable(false);
    const hat = await createListItem('t1', { kind: 'packing', name: 'Hat', position: 2 });
    const socks = await createListItem('t1', { kind: 'packing', name: 'Socks', position: 1 });
    expect(await names()).toEqual(['Socks', 'Hat']);

    await updateListItem('t1', socks.id, { done: true });
    expect((await listTripListItems('t1'))[0]).toMatchObject({ name: 'Socks', done: true });
    await deleteListItem('t1', hat.id);
    expect(await names()).toEqual(['Socks']);

    // What was never on the server is sent as it ended up
    const waiting = await getOutbox();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({
      collection: 'trip_list_items',
      action: 'create',
      data: { name: 'Socks', done: true },
    });
  });

  it('says so when they are not on the device', async () => {
    client.collection('trip_list_items').getFullList.mockImplementation(noResponse);
    await expect(listTripListItems('t1')).rejects.toThrow('Not saved on this device');
  });

  it('are saved for offline use whenever they are read', async () => {
    const socks = { id: 'l1', trip: 't1', kind: 'packing', name: 'Socks', done: true };
    client.collection('trip_list_items').getFullList.mockResolvedValue([socks]);
    await listTripListItems('t1');
    await vi.waitFor(async () => expect((await getServerCopy('t1'))?.listItems).toEqual([socks]));

    setReachable(false);
    expect(await names()).toEqual(['Socks']);
  });
});

describe('syncChanges', () => {
  it('sends the changes in order and keeps what the server answered', async () => {
    setReachable(false);
    await createExpense({ name: 'Coffee', trip: 't1' });
    await updateExpense('e1', { name: 'Bus', trip: 't1' });
    await saveTripNotes('t1', 'New notes');

    setReachable(true);
    serverApplies();
    await syncChanges();

    expect(client.pb.send.mock.calls[0][0]).toBe('/api/surmai/trip/t1/sync');
    expect(sentChanges().map((sent) => [sent.collection, sent.action])).toEqual([
      ['trip_expenses', 'create'],
      ['trip_expenses', 'update'],
      ['trips', 'update'],
    ]);
    expect(await getOutbox()).toEqual([]);

    const server = await getServerCopy('t1');
    expect(server?.expenses.map((expense) => expense.name).sort()).toEqual(['Bus', 'Coffee']);
    expect(server?.trip.notes).toBe('New notes');
    expect(server?.trip.canUpdate).toBe(true);
  });

  it("stops showing the server's expense totals once an expense change is applied, until the trip is saved again", async () => {
    const expenseSummary = { currency: 'EUR', count: 1, total: 25 } as SavedTrip['expenseSummary'];
    await putSavedTrip({ ...savedTrip(), expenseSummary });

    setReachable(false);
    await saveTripNotes('t1', 'New notes');
    setReachable(true);
    serverApplies();
    await syncChanges();
    expect((await getServerCopy('t1'))?.expenseSummary).toEqual(expenseSummary);

    setReachable(false);
    await createExpense({ name: 'Coffee', trip: 't1' });
    setReachable(true);
    // the refresh after sending fails here, as it can when the connection drops again
    await syncChanges();
    expect((await getServerCopy('t1'))?.expenseSummary).toBeUndefined();
  });

  it('keeps the changes when the server cannot be reached, and sends the same ones again later', async () => {
    setReachable(false);
    const created = await createExpense({ name: 'Coffee', trip: 't1' });

    setReachable(true);
    client.pb.send.mockImplementationOnce(noResponse);
    await syncChanges();
    expect(await getOutbox()).toHaveLength(1);

    serverApplies();
    setReachable(true);
    await syncChanges();
    const [first, second] = [sentChanges(0), sentChanges(1)];
    expect(second).toEqual(first);
    expect(second[0].recordId).toBe(created.id);
    expect(await getOutbox()).toEqual([]);
  });

  it('waits for a new sign-in when the session has expired', async () => {
    setReachable(false);
    await createExpense({ name: 'Coffee', trip: 't1' });
    client.pb.authStore.isValid = false;
    setReachable(true);

    await syncChanges();
    expect(client.pb.send).not.toHaveBeenCalled();
    expect(getSyncState().needsSignIn).toBe(true);
    expect(await getOutbox()).toHaveLength(1);
  });

  it('keeps a conflict for the user, and keep mine sends it again over the server value', async () => {
    setReachable(false);
    await updateExpense('e1', { name: 'Bus', trip: 't1' });
    setReachable(true);

    client.pb.send.mockImplementationOnce(async (_url: string, options: { body: { changes: Change[] } }) => ({
      results: [
        {
          id: options.body.changes[0].id,
          status: 'conflict',
          conflicts: [{ field: 'name', old: 'Taxi', mine: 'Bus', theirs: 'Airport taxi' }],
          record: { ...taxi, name: 'Airport taxi' },
        },
      ],
    }));
    await syncChanges();

    expect(await getOutbox()).toEqual([]);
    const [conflict] = await getConflicts();
    expect(conflict).toMatchObject({
      status: 'conflict',
      fields: [{ field: 'name', mine: 'Bus', theirs: 'Airport taxi' }],
    });
    // Nothing is overwritten: the device shows what the server has until the user decides
    expect((await getSavedTrip('t1'))?.expenses[0].name).toBe('Airport taxi');

    serverApplies();
    await keepMine(conflict);
    await syncChanges();

    expect(await getConflicts()).toEqual([]);
    expect(sentChanges(1)[0].fields).toEqual({ name: { old: 'Airport taxi', new: 'Bus' } });
  });

  it('brings back a record deleted on the server when the user keeps their edit', async () => {
    setReachable(false);
    await updateExpense('e1', { name: 'Bus', trip: 't1' });
    setReachable(true);

    client.pb.send.mockImplementationOnce(async (_url: string, options: { body: { changes: Change[] } }) => ({
      results: [{ id: options.body.changes[0].id, status: 'conflict', deleted: true, conflicts: [{ field: 'name' }] }],
    }));
    await syncChanges();
    expect((await getServerCopy('t1'))?.expenses).toEqual([]);

    const [conflict] = await getConflicts();
    setReachable(false);
    await keepMine(conflict);
    const [queued] = await getOutbox();
    expect(queued).toMatchObject({
      action: 'create',
      recordId: 'e1',
      data: { name: 'Bus', category: 'transportation' },
    });
  });

  it('keep theirs drops the change', async () => {
    setReachable(false);
    await deleteExpense('e1', 't1');
    setReachable(true);
    client.pb.send.mockImplementationOnce(async (_url: string, options: { body: { changes: Change[] } }) => ({
      results: [{ id: options.body.changes[0].id, status: 'conflict', conflicts: [{ field: 'name' }], record: taxi }],
    }));
    await syncChanges();

    const [conflict] = await getConflicts();
    await keepTheirs(conflict);
    expect(await getConflicts()).toEqual([]);
    expect(await getOutbox()).toEqual([]);
    expect((await getSavedTrip('t1'))?.expenses).toHaveLength(1);
  });

  // 404: the trip was deleted. 403: it is no longer shared with this user, who is still signed in.
  it.each([404, 403])(
    'reports the changes of a trip answered with %i instead of retrying them forever',
    async (status) => {
      setReachable(false);
      await createExpense({ name: 'Coffee', trip: 't1' });
      setReachable(true);
      client.pb.send.mockRejectedValueOnce(new ClientResponseError({ status, response: { message: 'No access' } }));

      await syncChanges();
      expect(await getOutbox()).toEqual([]);
      expect(await getConflicts()).toMatchObject([{ status: 'rejected', reason: 'trip-gone' }]);
      expect(getSyncState().needsSignIn).toBe(false);
    }
  );

  it('sends a change again when the user tries again, for example once they can edit the trip again', async () => {
    setReachable(false);
    const created = await createExpense({ name: 'Coffee', trip: 't1' });
    setReachable(true);
    client.pb.send.mockRejectedValueOnce(new ClientResponseError({ status: 403, response: { message: 'No access' } }));
    await syncChanges();
    const [rejected] = await getConflicts();

    serverApplies();
    await tryAgain(rejected);
    await syncChanges();

    expect(await getConflicts()).toEqual([]);
    expect(await getOutbox()).toEqual([]);
    const resent = sentChanges(0);
    expect(resent).toMatchObject([{ action: 'create', recordId: created.id, data: { name: 'Coffee' } }]);
    expect(resent[0]).not.toHaveProperty('sendingSince');
  });

  it('gives a change the server keeps failing on to the user, instead of holding back the trip for good', async () => {
    setReachable(false);
    await createExpense({ name: 'Coffee', trip: 't1' });
    setReachable(true);
    client.pb.send.mockRejectedValue(
      new ClientResponseError({ status: 500, response: { message: 'Could not apply the changes' } })
    );

    for (let attempt = 1; attempt < outbox.MAX_ATTEMPTS; attempt++) {
      await syncChanges();
      expect(await getOutbox()).toMatchObject([{ attempts: attempt }]);
    }
    expect(await getConflicts()).toEqual([]);

    await syncChanges();
    expect(await getOutbox()).toEqual([]);
    const [failed] = await getConflicts();
    expect(failed).toMatchObject({ status: 'rejected', reason: 'failed', message: expect.stringContaining('500') });
    expect(failed.change).not.toHaveProperty('attempts');
    // The trip is no longer read from the device copy only
    expect(await outbox.hasPendingChanges('t1')).toBe(false);
  });

  it('does not count a send that got no answer at all as a failure', async () => {
    setReachable(false);
    await createExpense({ name: 'Coffee', trip: 't1' });
    setReachable(true);
    client.pb.send.mockImplementation(noResponse);
    for (let attempt = 0; attempt < outbox.MAX_ATTEMPTS + 1; attempt++) {
      setReachable(true);
      await syncChanges();
    }
    expect(await getOutbox()).toHaveLength(1);
    expect((await getOutbox())[0].attempts).toBeUndefined();
  });
});

describe('another person signing in on the device', () => {
  it("keeps the previous person's unsent changes and conflicts, and removes their saved trips", async () => {
    const unsent = [change({ id: 'x', action: 'create', data: { name: 'Taxi' } })];
    await storeSet('alice/outbox', unsent);
    await storeSet('alice/conflicts', [{ id: 'y' }]);
    await storeSet('alice/trip/t9', savedTrip());
    await storeSet('alice/trips', []);

    // The signed-in user is "u"; saving trips for them clears what belongs to others
    await clearSavedData({ keepCurrentUser: true });
    expect(await storeGet('alice/outbox')).toEqual(unsent);
    expect(await storeGet('alice/conflicts')).toEqual([{ id: 'y' }]);
    expect(await storeGet('alice/trip/t9')).toBeUndefined();
    expect(await storeGet('alice/trips')).toBeUndefined();

    // Signing out removes the signed-out user's changes, but still not anyone else's
    await storeSet('u/outbox', unsent);
    await clearSavedData();
    expect(await storeGet('alice/outbox')).toEqual(unsent);
    expect(await storeGet('u/outbox')).toBeUndefined();
    expect(await storeGet('u/trip/t1')).toBeUndefined();
  });
});
