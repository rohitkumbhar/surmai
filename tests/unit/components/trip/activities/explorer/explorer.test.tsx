import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { ExplorePlace } from '@src/lib/api';
import type { Trip } from '@src/types/trips';

const explorePlaces = vi.fn();
const listActivities = vi.fn();
const saveActivity = vi.fn();

vi.mock('@src/lib/api', () => ({
  explorePlaces: (...args: unknown[]) => explorePlaces(...args),
  listActivities: (...args: unknown[]) => listActivities(...args),
  saveActivity: (...args: unknown[]) => saveActivity(...args),
}));

const showSaveErrorNotification = vi.fn();
vi.mock('@src/lib/notifications.tsx', () => ({
  showSaveErrorNotification: (...args: unknown[]) => showSaveErrorNotification(...args),
}));

const {
  activityFromPlace,
  areaForView,
  distanceInMeters,
  explorableDestinations,
  humanizeKind,
  MAX_RADIUS,
  MIN_RADIUS,
} = await import('@src/components/trip/activities/explorer/explorerHelpers');
const { settle } = await import('@src/components/trip/activities/explorer/useBottomSheet');
const { useExplorerState } = await import('@src/components/trip/activities/explorer/useExplorerState');

const trip = {
  id: 'trip1',
  name: 'Rome',
  startDate: '2026-06-01 00:00:00.000Z',
  endDate: '2026-06-05 00:00:00.000Z',
  ownerId: 'u1',
  destinations: [
    { id: 'nowhere', name: 'Nowhere' },
    { id: 'rome', name: 'Rome', latitude: '41.9028', longitude: '12.4964' },
    { id: 'null-island', name: 'Zero', latitude: '0', longitude: '0' },
  ],
} as Trip;

const colosseum: ExplorePlace = {
  id: 'way/1',
  name: 'Colosseum',
  category: 'attractions',
  kind: 'archaeological_site',
  latitude: 41.8902,
  longitude: 12.4922,
  address: 'Piazza del Colosseo, Roma',
  website: 'https://colosseo.it',
};
const trattoria: ExplorePlace = {
  id: 'node/2',
  name: 'Trattoria',
  category: 'food_drink',
  kind: 'restaurant',
  latitude: 41.9,
  longitude: 12.5,
};

describe('explorer helpers', () => {
  it('measures distances on the earth', () => {
    // one degree of latitude is about 111 km
    expect(distanceInMeters([0, 0], [1, 0])).toBeGreaterThan(110_000);
    expect(distanceInMeters([0, 0], [1, 0])).toBeLessThan(112_000);
    expect(distanceInMeters([41.9, 12.5], [41.9, 12.5])).toBe(0);
  });

  it('searches the circle the map shows, within the radius the server allows', () => {
    expect(areaForView([41.90281234, 12.49641234], [41.91, 12.51])).toEqual({
      latitude: 41.9028,
      longitude: 12.4964,
      radius: 1400,
    });
    expect(areaForView([41.9, 12.5], [45, 16]).radius).toBe(MAX_RADIUS);
    expect(areaForView([41.9, 12.5], [41.9, 12.5]).radius).toBe(MIN_RADIUS);
  });

  it('wraps a map that was panned around the world', () => {
    expect(areaForView([10, 190], [10.01, 190.01]).longitude).toBe(-170);
  });

  it('only explores destinations with coordinates', () => {
    expect(explorableDestinations(trip).map((d) => d.id)).toEqual(['rome']);
  });

  it('names kinds', () => {
    expect(humanizeKind('theme_park')).toBe('Theme park');
    expect(humanizeKind('')).toBe('');
  });

  it('saves a place as a draft activity that shows on the trip map', () => {
    expect(activityFromPlace(colosseum, trip, 'Unknown')).toEqual({
      name: 'Colosseum',
      description: 'Archaeological site',
      address: 'Piazza del Colosseo, Roma',
      startDate: trip.startDate,
      endDate: trip.startDate,
      link: 'https://colosseo.it',
      metadata: {
        isDraft: true,
        source: 'explorer',
        osmId: 'way/1',
        category: 'attractions',
        place: { id: 'way/1', name: 'Colosseum', latitude: '41.8902', longitude: '12.4922' },
      },
    });
    expect(activityFromPlace(trattoria, trip, 'Unknown').address).toBe('Unknown');
  });
});

describe('the sheet on a phone', () => {
  it('comes to rest at the nearest height', () => {
    expect(settle(20, 0)).toBe('low');
    expect(settle(50, 0.1)).toBe('half');
    expect(settle(80, -0.1)).toBe('full');
  });

  it('goes to the next height when it is flicked', () => {
    expect(settle(60, -1)).toBe('full');
    expect(settle(56, 1)).toBe('low');
    expect(settle(90, 1)).toBe('half');
    expect(settle(94, -1)).toBe('full');
    expect(settle(14, 1)).toBe('low');
  });
});

describe('useExplorerState', () => {
  beforeEach(() => {
    explorePlaces.mockReset().mockImplementation(async (_tripId: string, search: { categories: string[] }) => {
      const category = search.categories[0];
      return { places: [colosseum, trattoria].filter((place) => place.category === category) };
    });
    listActivities.mockReset().mockResolvedValue([]);
    saveActivity.mockReset().mockResolvedValue({});
    showSaveErrorNotification.mockReset();
  });

  it('searches around the first destination with coordinates, one category at a time', async () => {
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.places).toHaveLength(1));
    // food is off by default
    expect(explorePlaces.mock.calls.map(([, search]) => search.categories)).toEqual([
      ['attractions'],
      ['culture'],
      ['outdoors'],
    ]);
    expect(explorePlaces).toHaveBeenCalledWith('trip1', {
      area: { destinationId: 'rome', radius: 5000 },
      categories: ['attractions'],
      kinds: [],
      name: '',
    });
    expect(result.current.center).toEqual([41.9028, 12.4964]);
    expect(result.current.places).toEqual([colosseum]);

    // turning a category on asks for that one only
    act(() => result.current.toggleCategory('food_drink'));
    await waitFor(() => expect(result.current.places).toEqual([colosseum, trattoria]));
    expect(explorePlaces).toHaveBeenCalledTimes(4);

    act(() => result.current.toggleCategory('attractions'));
    expect(result.current.places).toEqual([trattoria]);
    expect(explorePlaces).toHaveBeenCalledTimes(4);
  });

  it('searches the area the map was moved to, by name', async () => {
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });
    await waitFor(() => expect(explorePlaces).toHaveBeenCalledTimes(3));

    act(() => result.current.onViewMoved({ latitude: 41.89, longitude: 12.49, radius: 2000 }));
    expect(result.current.viewMoved).toBe(true);
    act(() => result.current.setNameInput('  Colosseo '));
    act(() => result.current.searchByName());

    await waitFor(() => expect(explorePlaces).toHaveBeenCalledTimes(6));
    expect(explorePlaces).toHaveBeenCalledWith('trip1', {
      area: { latitude: 41.89, longitude: 12.49, radius: 2000 },
      categories: ['attractions'],
      kinds: [],
      name: 'Colosseo',
    });
    expect(result.current.viewMoved).toBe(false);
  });

  it('shows only the kinds that were chosen', async () => {
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });
    await waitFor(() => expect(explorePlaces).toHaveBeenCalledTimes(3));

    act(() => result.current.setKinds(['history']));
    await waitFor(() => expect(explorePlaces).toHaveBeenCalledTimes(4));
    expect(explorePlaces.mock.lastCall![1]).toMatchObject({ categories: ['attractions'], kinds: ['history'] });

    // Without its category a kind means nothing
    act(() => result.current.toggleCategory('attractions'));
    expect(result.current.kinds).toEqual([]);
  });

  it('asks again while the server is getting the places', async () => {
    explorePlaces.mockResolvedValueOnce({ places: [], preparing: true });
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.preparing).toBe(true));
    expect(result.current.isFetching).toBe(false);
    await waitFor(() => expect(result.current.preparing).toBe(false), { timeout: 4000 });
    expect(explorePlaces).toHaveBeenCalledTimes(4);
  });

  it('adds a place to the trip and marks it added', async () => {
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useExplorerState(trip, true, onSuccess), { wrapper: withQueryClient() });
    await waitFor(() => expect(result.current.places).toHaveLength(1));

    await act(() => result.current.addPlace(colosseum));

    expect(saveActivity).toHaveBeenCalledWith(
      'trip1',
      { entityData: expect.objectContaining({ name: 'Colosseum', metadata: expect.objectContaining({ isDraft: true }) }) },
      []
    );
    expect(result.current.addedIds.has('way/1')).toBe(true);
    expect(onSuccess).toHaveBeenCalled();
  });

  it('knows places added on an earlier visit', async () => {
    listActivities.mockResolvedValue([{ id: 'a1', name: 'Colosseum', metadata: { osmId: 'way/1' } }]);
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.addedIds.has('way/1')).toBe(true));
  });

  it('reports a place that could not be saved', async () => {
    saveActivity.mockRejectedValue(new Error('nope'));
    const { result } = renderHook(() => useExplorerState(trip, true, vi.fn()), { wrapper: withQueryClient() });
    await waitFor(() => expect(result.current.places).toHaveLength(1));

    await act(() => result.current.addPlace(colosseum));

    expect(showSaveErrorNotification).toHaveBeenCalled();
    expect(result.current.addedIds.has('way/1')).toBe(false);
  });

  it('does not search a trip without coordinates', () => {
    const { result } = renderHook(() => useExplorerState({ ...trip, destinations: [] }, true, vi.fn()), {
      wrapper: withQueryClient(),
    });
    expect(result.current.center).toBeNull();
    expect(explorePlaces).not.toHaveBeenCalled();
  });
});
