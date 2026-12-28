import { useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase';
import { withQueryClient } from '@tests/unit/helpers/queryClient';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
  pocketBaseClients: { user: client.pb, admin: client.pbAdmin },
}));

vi.mock('@src/lib/offline/savedData.ts', () => ({
  getSavedTrips: vi.fn().mockResolvedValue([]),
}));

const { tripTravellersQuery } = await import('@src/lib/api/pocketbase/traveller_profiles');

const ada = { id: 'tp-1', legalName: 'Ada Lovelace' };
const alan = { id: 'tp-2', legalName: 'Alan Turing' };

beforeEach(() => {
  client.reset();
  client
    .collection('traveller_profiles')
    .getFullList.mockImplementation(async ({ filter }: { filter: string }) =>
      [ada, alan].filter((profile) => filter.includes(profile.id))
    );
});

describe('the profiles of a trip', () => {
  it('are loaded again when a traveler is assigned to the trip', async () => {
    const { result, rerender } = renderHook(({ travellers }) => useQuery(tripTravellersQuery('trip-1', travellers)), {
      wrapper: withQueryClient(),
      initialProps: { travellers: ['tp-1'] },
    });
    await waitFor(() => expect(result.current.data?.map((profile) => profile.legalName)).toEqual(['Ada Lovelace']));

    rerender({ travellers: ['tp-1', 'tp-2'] });

    await waitFor(() =>
      expect(result.current.data?.map((profile) => profile.legalName)).toEqual(['Ada Lovelace', 'Alan Turing'])
    );
  });
});
