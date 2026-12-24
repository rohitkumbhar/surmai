import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { CATEGORIES } from '@src/components/trip/activities/explorer/categories.ts';
import {
  activityFromPlace,
  DEFAULT_RADIUS,
  explorableDestinations,
} from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { explorePlaces, listActivities, saveActivity } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { ExploreArea, ExplorePlace, ExploreResult } from '@src/lib/api';
import type { Activity, Trip } from '@src/types/trips.ts';

/** The place picked in the list, which the map then moves to, or on the map itself */
export type Selection = { place: ExplorePlace; from: 'list' | 'map' };

const DEFAULT_CATEGORIES = ['attractions', 'culture', 'outdoors'];

/** How often to ask again while the server is still getting places, in milliseconds */
const ASK_AGAIN = 1500;
const ASK_AGAIN_FAILING = 10_000;

export const useExplorerState = (trip: Trip, opened: boolean, onSuccess: () => void) => {
  const { t } = useTranslation();
  const { placesExplorerHidden } = useSurmaiContext();
  const queryClient = useQueryClient();
  const destinations = useMemo(() => explorableDestinations(trip), [trip]);

  const [destinationId, setDestinationId] = useState<string | null>(destinations[0]?.id ?? null);
  const [area, setArea] = useState<ExploreArea | null>(
    destinations[0] ? { destinationId: destinations[0].id, radius: DEFAULT_RADIUS } : null
  );
  // The area the map shows after the user moved it, until they search it
  const [viewArea, setViewArea] = useState<ExploreArea | null>(null);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  // Narrows the categories they belong to; none means all of a category
  const [kinds, setKinds] = useState<string[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [name, setName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [addedHere, setAddedHere] = useState<Set<string>>(new Set());
  const [selection, setSelection] = useState<Selection | null>(null);

  const destination = destinations.find((d) => d.id === destinationId) || null;

  const offered = CATEGORIES.filter((category) => !placesExplorerHidden?.includes(category.value));
  const active = offered.filter((category) => categories.includes(category.value));
  const chosenKinds = (category: (typeof active)[number]) =>
    category.kinds.map((kind) => kind.value).filter((kind) => kinds.includes(kind));
  // Once some kinds are chosen, only those are shown
  const narrowed = active.some((category) => chosenKinds(category).length > 0);

  // One search per category, so turning one on or off only asks for that one
  const searches = useQueries({
    queries: active
      .filter((category) => !narrowed || chosenKinds(category).length > 0)
      .map((category) => ({
        queryKey: ['explorePlaces', trip.id, area, name, category.value, chosenKinds(category)],
        queryFn: () =>
          explorePlaces(trip.id, { area: area!, categories: [category.value], kinds: chosenKinds(category), name }),
        enabled: opened && !!area,
        staleTime: 10 * 60 * 1000,
        retry: false,
        refetchInterval: ({ state }: { state: { data?: ExploreResult } }) =>
          state.data?.preparing ? (state.data.failing ? ASK_AGAIN_FAILING : ASK_AGAIN) : (false as const),
      })),
  });
  // Asking again for what is still on its way does not count as loading
  const isFetching = searches.some((search) => search.isFetching && !search.data);
  const preparing = searches.some((search) => search.data?.preparing);
  const failing = searches.some((search) => search.data?.failing);
  const uncovered = searches.some((search) => search.data?.uncovered);
  const error = searches.find((search) => search.error)?.error || null;
  const seen = new Set<string>();
  const places = searches
    .flatMap((search) => search.data?.places || [])
    .filter((place) => !seen.has(place.id) && !!seen.add(place.id));

  // Places already in the trip, from this explorer or an earlier visit
  const { data: activities } = useQuery<Activity[]>({
    queryKey: ['listActivities', trip.id],
    queryFn: () => listActivities(trip.id),
    enabled: opened,
  });
  const addedIds = useMemo(() => {
    const ids = new Set(addedHere);
    activities?.forEach((activity) => {
      if (activity.metadata?.osmId) {
        ids.add(String(activity.metadata.osmId));
      }
    });
    return ids;
  }, [activities, addedHere]);

  const center: [number, number] | null = destination
    ? [Number(destination.latitude), Number(destination.longitude)]
    : null;

  const changeDestination = (id: string | null) => {
    setDestinationId(id);
    setArea(id ? { destinationId: id, radius: DEFAULT_RADIUS } : null);
    setViewArea(null);
    setName('');
    setNameInput('');
  };

  const toggleCategory = (key: string) => {
    setCategories((current) => (current.includes(key) ? current.filter((c) => c !== key) : [...current, key]));
    // What a category was narrowed to goes with it
    const own = CATEGORIES.find((category) => category.value === key)?.kinds.map((kind) => kind.value) || [];
    setKinds((current) => current.filter((kind) => !own.includes(kind)));
  };

  const onViewMoved = useCallback((moved: ExploreArea) => setViewArea(moved), []);

  const searchThisArea = () => {
    if (viewArea) {
      setArea(viewArea);
      setViewArea(null);
    }
  };

  const searchByName = () => {
    setName(nameInput.trim());
    if (viewArea) {
      setArea(viewArea);
      setViewArea(null);
    }
  };

  const addPlace = async (place: ExplorePlace) => {
    setSavingId(place.id);
    try {
      await saveActivity(
        trip.id,
        { entityData: activityFromPlace(place, trip, t('explorer_unknown_address', 'Address not known')) },
        []
      );
      setAddedHere((current) => new Set(current).add(place.id));
      await queryClient.invalidateQueries({ queryKey: ['listActivities', trip.id] });
      onSuccess();
    } catch (err) {
      showSaveErrorNotification({ error: err, title: t('activity_save_failed', 'Unable to save Activity') });
    } finally {
      setSavingId(null);
    }
  };

  return {
    destinations,
    destination,
    center,
    changeDestination,
    categories,
    toggleCategory,
    offered,
    active,
    kinds,
    setKinds,
    nameInput,
    setNameInput,
    name,
    searchByName,
    // The search is of another area than the destination
    movedAway: !!area && !('destinationId' in area),
    viewMoved: !!viewArea,
    onViewMoved,
    searchThisArea,
    places,
    isFetching,
    preparing,
    failing,
    uncovered,
    error,
    addedIds,
    savingId,
    addPlace,
    // Gone when a search no longer finds it
    selection: selection && seen.has(selection.place.id) ? selection : null,
    select: (place: ExplorePlace, from: Selection['from']) => setSelection({ place, from }),
    deselect: (id: string) => setSelection((current) => (current?.place.id === id ? null : current)),
  };
};

export type ExplorerState = ReturnType<typeof useExplorerState>;
