import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { bodyOf, createMockPocketBase, fullListCall } from '@tests/unit/helpers/pocketbase';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
  pocketBaseClients: { user: client.pb, admin: client.pbAdmin },
}));

const api = await import('@src/lib/api/pocketbase/trips');

const trips = () => client.collection('trips');

beforeEach(() => client.reset());

describe('createTrip', () => {
  it('sends the trip to the trips collection', async () => {
    await api.createTrip({ name: 'Paris', ownerId: 'u1' } as never);

    expect(trips().create).toHaveBeenCalledWith({ name: 'Paris', ownerId: 'u1' });
  });
});

describe('getTrip', () => {
  it('reads a single trip by id', async () => {
    await api.getTrip('t1');

    expect(trips().getOne).toHaveBeenCalledWith('t1');
  });
});

describe('listUpcomingTrips', () => {
  it('asks for trips that have not ended, soonest first', async () => {
    await api.listUpcomingTrips();

    const options = fullListCall(trips().getFullList);
    expect(options.sort).toBe('startDay,startDate');
    expect(options.filter).toMatch(
      /^\(endDay != "" && endDay >= "(\d{4}-\d{2}-\d{2})"\) \|\| \(endDay = "" && endDate >= "\1"\)$/
    );
  });
});

describe('listPastTrips', () => {
  it('asks for trips that have ended, most recent first', async () => {
    await api.listPastTrips();

    const options = fullListCall(trips().getFullList);
    expect(options.sort).toBe('-endDay,-endDate');
    expect(options.filter).toMatch(
      /^\(endDay != "" && endDay < "(\d{4}-\d{2}-\d{2})"\) \|\| \(endDay = "" && endDate < "\1"\)$/
    );
  });
});

describe('updateTrip', () => {
  it('updates the named trip', async () => {
    await api.updateTrip('t1', { name: 'Renamed' } as never);

    expect(trips().update).toHaveBeenCalledWith('t1', { name: 'Renamed' });
  });

  it('sends the days along with the dates', async () => {
    vi.stubEnv('TZ', 'America/New_York');
    await api.updateTrip('t1', {
      startDate: new Date(2027, 3, 10, 0, 0, 0),
      endDate: new Date(2027, 3, 14, 23, 59, 59, 999),
    } as never);

    expect(trips().update).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ startDay: '2027-04-10T00:00:00Z', endDay: '2027-04-14T00:00:00Z' })
    );
    vi.unstubAllEnvs();
  });
});

describe('withLocalDates', () => {
  it('shows a trip on its days in every browser', () => {
    const trip = {
      id: 't1',
      // saved by an older app in Paris
      startDate: '2027-04-09 22:00:00.000Z',
      endDate: '2027-04-14 21:59:59.999Z',
      startDay: '2027-04-10 00:00:00.000Z',
      endDay: '2027-04-14 00:00:00.000Z',
    } as never;
    for (const zone of ['America/New_York', 'Asia/Tokyo', 'Pacific/Honolulu', 'Europe/Paris']) {
      vi.stubEnv('TZ', zone);
      const local = api.withLocalDates(trip) as { startDate: string; endDate: string };
      expect(dayjs(local.startDate).format('YYYY-MM-DD HH:mm')).toBe('2027-04-10 00:00');
      expect(dayjs(local.endDate).format('YYYY-MM-DD')).toBe('2027-04-14');
    }
    vi.unstubAllEnvs();
  });

  it('reads a trip without days as it was saved', () => {
    const trip = { id: 't1', startDate: '2027-04-09 22:00:00.000Z', endDate: '2027-04-14 21:59:59.999Z' } as never;
    expect(api.withLocalDates(trip)).toBe(trip);
  });
});

describe('deleteTrip', () => {
  it('deletes the named trip', async () => {
    await api.deleteTrip('t1');

    expect(trips().delete).toHaveBeenCalledWith('t1');
  });
});

describe('collaborators', () => {
  it('adds collaborators without replacing the existing ones', async () => {
    await api.addCollaborators('t1', ['u2', 'u3']);

    // the + suffix is PocketBase's append operator
    expect(trips().update).toHaveBeenCalledWith('t1', { 'collaborators+': ['u2', 'u3'] });
  });

  it('removes a single collaborator', async () => {
    await api.deleteCollaborator('t1', 'u2');

    expect(trips().update).toHaveBeenCalledWith('t1', { 'collaborators-': 'u2' });
  });

  it('asks the backend for the collaborator records', async () => {
    await api.listCollaborators({ tripId: 't1' });

    expect(client.pb.send).toHaveBeenCalledWith('/api/surmai/trip/t1/collaborators', { method: 'GET' });
  });
});

describe('saveTripNotes', () => {
  it('updates only the notes', async () => {
    await api.saveTripNotes('t1', '<p>Remember the adapter</p>');

    expect(trips().update).toHaveBeenCalledWith('t1', { notes: '<p>Remember the adapter</p>' });
  });
});

describe('uploadTripCoverImage', () => {
  it('sends the image as form data', async () => {
    const file = new Blob(['image bytes']);

    await api.uploadTripCoverImage('t1', file);

    expect(trips().update.mock.calls[0][0]).toBe('t1');
    const body = bodyOf<FormData>(trips().update);
    expect(body).toBeInstanceOf(FormData);
    expect(body.get('coverImage')).toBeInstanceOf(Blob);
  });
});
