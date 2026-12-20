import { ClientResponseError } from 'pocketbase';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase.ts';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase.ts', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
}));

const { isReachable, setReachable } = await import('@src/lib/offline/connectivity.ts');
const { clearSavedData, getSavedTrip, putSavedTrip, putSavedTripList } = await import('@src/lib/offline/savedData.ts');
const { NotSavedError, readWithFallback } = await import('@src/lib/offline/readWithFallback.ts');
const { getTrip, listPastTrips, listUpcomingTrips } = await import('@src/lib/api/pocketbase/trips.ts');
const { getTripExpenseSummary } = await import('@src/lib/api/pocketbase/expenses.ts');

import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { Trip } from '@src/types/trips.ts';

const noResponse = () => Promise.reject(new ClientResponseError({ status: 0 }));
const trip = (id: string, endDate: string) => ({ id, endDate, canUpdate: true }) as unknown as Trip;
const saved = (record: Trip) => ({ savedAt: 1, trip: record, files: [], travellers: [] }) as unknown as SavedTrip;

beforeEach(async () => {
  client.pb.authStore.isValid = true;
  client.pb.authStore.record = { id: 'u' };
  setReachable(true);
  await clearSavedData();
});

afterEach(() => setReachable(true));

describe('readWithFallback', () => {
  it('prefers the server over the saved copy', async () => {
    await expect(
      readWithFallback(
        async () => 'live',
        async () => 'saved'
      )
    ).resolves.toBe('live');
  });

  it('uses the saved copy and reports the server as unreachable when there is no response', async () => {
    await expect(readWithFallback(noResponse, async () => 'saved')).resolves.toBe('saved');
    expect(isReachable()).toBe(false);
  });

  it('says so when there is neither a server nor a saved copy', async () => {
    await expect(readWithFallback(noResponse, async () => undefined)).rejects.toBeInstanceOf(NotSavedError);
  });

  it('does not hide an answer from the server behind the saved copy', async () => {
    const forbidden = new ClientResponseError({ status: 403 });
    await expect(
      readWithFallback(
        () => Promise.reject(forbidden),
        async () => 'saved'
      )
    ).rejects.toBe(forbidden);
  });

  it('does not ask the server with an expired session, which would get empty lists', async () => {
    client.pb.authStore.isValid = false;
    const live = vi.fn(async () => 'empty');
    await expect(readWithFallback(live, async () => 'saved')).resolves.toBe('saved');
    expect(live).not.toHaveBeenCalled();
  });
});

describe('saved trips', () => {
  // Expenses, bookings and notes can be changed offline, so the trip keeps the access the server gave
  it('serves a saved trip with its access while the server is unreachable', async () => {
    await putSavedTrip(saved(trip('a', '2030-01-01')));
    client.collection('trips').getOne.mockImplementationOnce(noResponse);

    await expect(getTrip('a')).resolves.toMatchObject({ id: 'a', canUpdate: true });
  });

  it('forgets a trip the server no longer has', async () => {
    await putSavedTrip(saved(trip('a', '2030-01-01')));
    client
      .collection('trips')
      .getOne.mockImplementationOnce(() => Promise.reject(new ClientResponseError({ status: 404 })));

    await expect(getTrip('a')).rejects.toBeInstanceOf(ClientResponseError);
    await expect(getSavedTrip('a')).resolves.toBeUndefined();
  });

  it('splits the saved list by the date on which it is read', async () => {
    await putSavedTripList([trip('old', '2000-01-01 00:00:00Z'), trip('next', '2999-01-01 00:00:00Z')]);
    client.collection('trips').getFullList.mockImplementation(noResponse);

    expect((await listUpcomingTrips()).map((t) => t.id)).toEqual(['next']);
    expect((await listPastTrips()).map((t) => t.id)).toEqual(['old']);
  });

  it("shows the saved copy of the server's expense totals when it cannot be reached", async () => {
    const expenseSummary = {
      currency: 'EUR',
      count: 1,
      converted: { e1: { value: 10, currency: 'EUR' } },
      total: 10,
      complete: true,
      missingRates: [],
      byCurrency: [],
      byCategory: [],
    };
    await putSavedTrip({ ...saved(trip('a', '2030-01-01')), expenseSummary });
    client.pb.send.mockImplementationOnce(noResponse);

    await expect(getTripExpenseSummary('a')).resolves.toEqual(expenseSummary);
  });

  it('does not show one user the trips of another', async () => {
    await putSavedTrip(saved(trip('a', '2030-01-01')));
    client.pb.authStore.record = { id: 'someone-else' };

    await expect(getSavedTrip('a')).resolves.toBeUndefined();
  });
});
