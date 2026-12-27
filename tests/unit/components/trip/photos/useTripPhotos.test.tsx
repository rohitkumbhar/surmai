import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SurmaiContext } from '@src/app/SurmaiContext.tsx';
import { useRefreshAlbums, useTripAlbums, useTripPhotos } from '@src/components/trip/photos/useTripPhotos.ts';

import { createTestQueryClient, withQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { ReactNode } from 'react';

const api = vi.hoisted(() => ({ listTripAlbums: vi.fn(), listTripPhotos: vi.fn() }));
vi.mock('@src/lib/api', () => api);

const settings = {
  demoMode: false,
  emailEnabled: false,
  signupsEnabled: false,
  version: { tag: 'dev' },
  isMobile: false,
};

const render = (photosEnabled: boolean, offline = false) => {
  const Queries = withQueryClient(createTestQueryClient());
  return renderHook(
    () => ({ albums: useTripAlbums('trip'), photos: useTripPhotos('trip'), refresh: useRefreshAlbums() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SurmaiContext.Provider value={{ ...settings, offline, photosEnabled }}>
          <Queries>{children}</Queries>
        </SurmaiContext.Provider>
      ),
    }
  );
};

describe('the albums of a trip', () => {
  beforeEach(() => {
    api.listTripAlbums.mockReset().mockResolvedValue([]);
    api.listTripPhotos.mockReset().mockResolvedValue([]);
  });

  it.each([
    [false, false],
    [true, true],
  ])('are not asked for with photos on: %s, offline: %s', (photosEnabled, offline) => {
    render(photosEnabled, offline);
    expect(api.listTripAlbums).not.toHaveBeenCalled();
    expect(api.listTripPhotos).not.toHaveBeenCalled();
  });

  it('are loaded anew after a change, even while the first load is still running', async () => {
    // Asked before the album was added, answered after
    let answerFirst: Record<string, (value: unknown[]) => void> = {};
    const slow = (name: string) => () =>
      new Promise((resolve) => {
        answerFirst = { ...answerFirst, [name]: resolve };
      });
    api.listTripAlbums.mockImplementationOnce(slow('albums')).mockResolvedValue([{ id: 'new' }]);
    api.listTripPhotos.mockImplementationOnce(slow('photos')).mockResolvedValue([{ id: 'new' }]);

    const { result } = render(true);
    await act(() => result.current.refresh('trip'));
    answerFirst.albums([]);
    answerFirst.photos([]);

    await waitFor(() => expect(result.current.albums.data).toEqual([{ id: 'new' }]));
    expect(result.current.photos.data).toEqual([{ id: 'new' }]);
  });
});
