import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { ExplorePlace } from '@src/lib/api';
import type { Place, Trip } from '@src/types/trips';

const explorePlaces = vi.fn();
const listActivities = vi.fn();
const listLodgings = vi.fn();
const saveActivity = vi.fn();

vi.mock('@src/lib/api', () => ({
  explorePlaces: (...args: unknown[]) => explorePlaces(...args),
  listActivities: (...args: unknown[]) => listActivities(...args),
  listLodgings: (...args: unknown[]) => listLodgings(...args),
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
  lodgingFromPlace,
  otherName,
  MAX_RADIUS,
  MIN_RADIUS,
} = await import('@src/components/trip/activities/explorer/explorerHelpers');
const { crowdedOut, newGround } = await import('@src/components/trip/activities/explorer/mapView');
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
const rome = trip.destinations![1];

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

const hotel: ExplorePlace = {
  id: 'way/3',
  name: 'Hotel Forum',
  category: 'stays',
  kind: 'hotel',
  latitude: 41.893,
  longitude: 12.488,
  address: 'Via Tor de Conti 25, Roma',
};
const hotelLocation = {
  id: 'way/3',
  name: 'Hotel Forum',
  latitude: 41.893,
  longitude: 12.488,
  address: 'Via Tor de Conti 25, Roma',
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

  it('gives the name in the language of the app, unless it is the local one', () => {
    const place = { ...colosseum, name: 'Colosseo', nameEn: 'Colosseum', names: { de: 'Kolosseum' } };
    expect(otherName(place, 'de-DE')).toBe('Kolosseum');
    expect(otherName(place, 'fr-FR')).toBe('Colosseum');
    expect(otherName(trattoria, 'de-DE')).toBeUndefined();
    const gate = { ...place, name: 'Brandenburger Tor', nameEn: 'Brandenburg Gate' };
    expect(otherName({ ...gate, names: { de: gate.name } }, 'de-DE')).toBeUndefined();
  });

  it('saves a place as a draft activity that shows on the trip map', () => {
    expect(activityFromPlace(colosseum, '2026-06-03T15:00:00', 'Unknown')).toEqual({
      name: 'Colosseum',
      description: 'Archaeological site',
      address: 'Piazza del Colosseo, Roma',
      startDate: '2026-06-03T00:00:00Z',
      endDate: '2026-06-03T00:00:00Z',
      link: 'https://colosseo.it',
      metadata: {
        isDraft: true,
        source: 'explorer',
        osmId: 'way/1',
        category: 'attractions',
        place: { id: 'way/1', name: 'Colosseum', latitude: '41.8902', longitude: '12.4922' },
      },
    });
    expect(activityFromPlace(trattoria, trip.startDate, 'Unknown').address).toBe('Unknown');
  });

  it('starts a lodging from a place to stay, for all nights of a trip to one destination', () => {
    expect(lodgingFromPlace(hotel, trip, rome)).toEqual({
      type: 'hotel',
      name: 'Hotel Forum',
      address: 'Via Tor de Conti 25, Roma',
      startDate: undefined,
      endDate: undefined,
      link: '',
      metadata: { place: rome, location: hotelLocation },
    });
    // As the app has them: the first and the last moment of a day in this browser
    const [startDate, endDate] = [new Date(2026, 5, 1), new Date(2026, 5, 5, 23, 59, 59)].map((d) => d.toISOString());
    const onlyRome = { ...trip, startDate, endDate, destinations: [rome] };
    const flat = { ...hotel, kind: 'apartment', address: undefined };
    expect(lodgingFromPlace(flat, onlyRome, rome)).toMatchObject({
      type: 'vacation_rental',
      address: 'Rome',
      startDate: '2026-06-01T15:00:00',
      endDate: '2026-06-05T11:00:00',
    });
    expect(lodgingFromPlace(hotel, { ...onlyRome, endDate: startDate }, rome).endDate).toBeUndefined();
  });
});

describe('crowded places', () => {
  it('gives way to better known ones nearby', () => {
    const at = (id: string, x: number, fame?: number) => ({ id, fame, position: { x, y: 0 } });
    expect([...crowdedOut([at('bench', 0), at('tower', 10, 7), at('museum', 20, 5), at('far', 100)])]).toEqual([
      'museum',
      'bench',
    ]);
    expect(crowdedOut([at('one', 0), at('two', 50)]).size).toBe(0);
  });
});

describe('newGround', () => {
  const view = { x: 400, y: 200 };

  it('is the part of the view that was not in the earlier one', () => {
    expect(newGround({ x: 0, y: 0 }, view, 0)).toBe(0);
    expect(newGround({ x: 100, y: 0 }, view, 0)).toBeCloseTo(0.25);
    expect(newGround({ x: -200, y: 100 }, view, 0)).toBeCloseTo(0.75);
    expect(newGround({ x: 0, y: 900 }, view, 0)).toBe(1);
  });

  it('is nothing when closer, and most of the view when further away', () => {
    expect(newGround({ x: 50, y: 0 }, view, 1)).toBe(0);
    expect(newGround({ x: 0, y: 0 }, view, -1)).toBeCloseTo(0.75);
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
      return { places: [colosseum, trattoria, hotel].filter((place) => place.category === category) };
    });
    listActivities.mockReset().mockResolvedValue([]);
    listLodgings.mockReset().mockResolvedValue([]);
    saveActivity.mockReset().mockResolvedValue({});
    showSaveErrorNotification.mockReset();
  });

  it('searches around the destination, one category at a time', async () => {
    const { result } = renderHook(() => useExplorerState(trip, rome), {
      wrapper: withQueryClient(new QueryClient()),
    });

    await waitFor(() => expect(result.current.places).toEqual([colosseum, trattoria]));
    expect(explorePlaces.mock.calls.map(([, search]) => search.categories)).toEqual([
      ['attractions'],
      ['outdoors'],
      ['food_drink'],
    ]);
    expect(explorePlaces).toHaveBeenCalledWith('trip1', {
      area: { destinationId: 'rome', radius: 5000 },
      categories: ['attractions'],
      kinds: [],
      name: '',
    });

    // turning a category off and on again shows what was found before
    act(() => result.current.toggleCategory('attractions'));
    expect(result.current.places).toEqual([trattoria]);
    expect(explorePlaces).toHaveBeenCalledTimes(3);

    act(() => result.current.toggleCategory('attractions'));
    expect(result.current.places).toEqual([colosseum, trattoria]);
    expect(explorePlaces).toHaveBeenCalledTimes(3);
  });

  it('searches the area the map was moved to, by name', async () => {
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });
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

  it('shows everything again once the name is gone, without asking for it again', async () => {
    const everything = explorePlaces.getMockImplementation()!;
    explorePlaces.mockImplementation(async (tripId: string, search: { categories: string[]; name: string }) =>
      search.name ? { places: [] } : everything(tripId, search)
    );
    // Keeps what was found for a while, as the app does
    const wrapper = withQueryClient(new QueryClient());
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper });
    await waitFor(() => expect(result.current.places).toEqual([colosseum, trattoria]));

    act(() => result.current.setNameInput('Atlantis'));
    // Not before it is asked for
    expect(result.current.places).toEqual([colosseum, trattoria]);
    act(() => result.current.searchByName());
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(result.current.places).toEqual([]);
    expect(explorePlaces).toHaveBeenCalledTimes(6);

    act(() => result.current.setNameInput(''));
    expect(result.current.name).toBe('');
    expect(result.current.places).toEqual([colosseum, trattoria]);
    expect(explorePlaces).toHaveBeenCalledTimes(6);
  });

  it('shows only the kinds that were chosen', async () => {
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });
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
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.preparing).toBe(true));
    expect(result.current.isFetching).toBe(false);
    await waitFor(() => expect(result.current.preparing).toBe(false), { timeout: 4000 });
    expect(explorePlaces).toHaveBeenCalledTimes(4);
  });

  it('adds a place to the trip and marks it added', async () => {
    const { result } = renderHook(() => useExplorerState(trip, rome, '2026-06-03T15:00:00'), {
      wrapper: withQueryClient(),
    });
    await waitFor(() => expect(result.current.places).toHaveLength(2));

    await act(() => result.current.addPlace(colosseum));

    expect(saveActivity).toHaveBeenCalledWith(
      'trip1',
      {
        entityData: expect.objectContaining({
          name: 'Colosseum',
          startDate: '2026-06-03T00:00:00Z',
          metadata: expect.objectContaining({ isDraft: true }),
        }),
      },
      []
    );
    expect(result.current.addedIds.has('way/1')).toBe(true);
  });

  it('knows places added on an earlier visit', async () => {
    listActivities.mockResolvedValue([{ id: 'a1', name: 'Colosseum', metadata: { osmId: 'way/1' } }]);
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.addedIds.has('way/1')).toBe(true));
    // The map shows the activity's own pin for it
    expect(result.current.plannedAs.get('way/1')).toBe('a1');
  });

  it('looks for places to stay when asked, and has their nights filled in before they are saved', async () => {
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });
    await waitFor(() => expect(result.current.places).toHaveLength(2));
    expect(result.current.categories).not.toContain('stays');

    act(() => result.current.toggleCategory('stays'));
    await waitFor(() => expect(result.current.places).toContainEqual(hotel));
    await act(() => result.current.addPlace(hotel));
    expect(result.current.newStay).toEqual(hotel);
    expect(saveActivity).not.toHaveBeenCalled();
    expect(result.current.addedIds.has('way/3')).toBe(false);

    act(() => result.current.closeNewStay());
    expect(result.current.newStay).toBeNull();
  });

  it('knows the lodgings of the trip, as long as they are at the same address', async () => {
    const lodging = { id: 'l1', address: hotelLocation.address, metadata: { location: hotelLocation } };
    listLodgings.mockResolvedValue([
      lodging,
      { id: 'l2', address: 'Elsewhere', metadata: { location: { ...hotelLocation, id: 'way/4' } } },
    ]);
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });

    await waitFor(() => expect(result.current.plannedAs.get('way/3')).toBe('l1'));
    expect(result.current.addedIds.has('way/3')).toBe(true);
    expect(result.current.addedIds.has('way/4')).toBe(false);
  });

  it('reports a place that could not be saved', async () => {
    saveActivity.mockRejectedValue(new Error('nope'));
    const { result } = renderHook(() => useExplorerState(trip, rome), { wrapper: withQueryClient() });
    await waitFor(() => expect(result.current.places).toHaveLength(2));

    await act(() => result.current.addPlace(colosseum));

    expect(showSaveErrorNotification).toHaveBeenCalled();
    expect(result.current.addedIds.has('way/1')).toBe(false);
  });

  it('starts over at another destination, with the same categories', async () => {
    const venice = { id: 'venice', name: 'Venice', latitude: '45.4408', longitude: '12.3155' } as Place;
    const { result, rerender } = renderHook(({ at }) => useExplorerState(trip, at), {
      wrapper: withQueryClient(),
      initialProps: { at: rome as Place | null },
    });
    await waitFor(() => expect(result.current.places).toHaveLength(2));
    act(() => result.current.toggleCategory('outdoors'));
    act(() => result.current.onViewMoved({ latitude: 41.89, longitude: 12.49, radius: 2000 }));
    act(() => result.current.select(colosseum, 'list'));

    explorePlaces.mockClear();
    rerender({ at: venice });
    expect(result.current.viewMoved).toBe(false);
    expect(result.current.selection).toBeNull();
    await waitFor(() => expect(explorePlaces).toHaveBeenCalledTimes(2));
    expect(explorePlaces.mock.calls.map(([, search]) => search.area)).toEqual([
      { destinationId: 'venice', radius: 5000 },
      { destinationId: 'venice', radius: 5000 },
    ]);
  });

  it('does not search the whole trip', () => {
    const { result } = renderHook(() => useExplorerState(trip, null), { wrapper: withQueryClient() });
    expect(result.current.places).toEqual([]);
    expect(explorePlaces).not.toHaveBeenCalled();
    expect(listActivities).not.toHaveBeenCalled();
  });
});
