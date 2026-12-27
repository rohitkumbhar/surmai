import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { locationAt } from '@src/components/places/placeAddress.ts';
import { CATEGORIES } from '@src/components/trip/activities/explorer/categories.ts';
import { activityFromPlace, DEFAULT_RADIUS, isStay } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { explorePlaces, listActivities, listLodgings, saveActivity } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { ExploreArea, ExplorePlace, ExploreResult } from '@src/lib/api';
import type { Activity, Lodging, Place, Trip } from '@src/types/trips.ts';

/** The place picked in the list, which the map then moves to, or on the map itself */
export type Selection = { place: ExplorePlace; from: 'list' | 'map' };

const around = (destinationId?: string): ExploreArea | null =>
  destinationId ? { destinationId, radius: DEFAULT_RADIUS } : null;

/** How often to ask again while the server is still getting places, in milliseconds */
const ASK_AGAIN = 1500;
const ASK_AGAIN_FAILING = 10_000;

/**
 * What the map finds to do around one of the trip's destinations. Without a
 * destination it does not look for anything, and remembers which categories
 * were on for the next one.
 */
export const useExplorerState = (
  trip: Trip,
  destination: Place | null,
  /** The day a place is added on */
  day: string = trip.startDate
) => {
  const { t } = useTranslation();
  const { placesExplorerHidden } = useSurmaiContext();
  const queryClient = useQueryClient();
  const destinationId = destination?.id;

  const [area, setArea] = useState<ExploreArea | null>(around(destinationId));
  // The area the map shows after the user moved it, until they search it
  const [viewArea, setViewArea] = useState<ExploreArea | null>(null);
  const [categories, setCategories] = useState<string[]>(
    CATEGORIES.filter((category) => !category.startsOff).map((category) => category.value)
  );
  // Narrows the categories they belong to; none means all of a category
  const [kinds, setKinds] = useState<string[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [name, setName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [addedHere, setAddedHere] = useState<Set<string>>(new Set());
  const [selection, setSelection] = useState<Selection | null>(null);
  // A place to stay that is being added, which needs its nights first
  const [newStay, setNewStay] = useState<ExplorePlace | null>(null);

  // Another destination starts a new search
  const [searchedId, setSearchedId] = useState(destinationId);
  if (searchedId !== destinationId) {
    setSearchedId(destinationId);
    setArea(around(destinationId));
    setViewArea(null);
    setName('');
    setNameInput('');
    setSelection(null);
    setNewStay(null);
  }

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
        enabled: !!area,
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
    enabled: !!area,
  });
  const { data: lodgings } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', trip.id],
    queryFn: () => listLodgings(trip.id),
    enabled: !!area,
  });

  // The entry each of those is in the trip, whose own pin then stands for the place
  const plannedAs = useMemo(() => {
    const entries = new Map<string, string>();
    activities?.forEach(({ id, metadata }) => {
      if (metadata?.osmId) {
        entries.set(String(metadata.osmId), id);
      }
    });
    lodgings?.forEach(({ id, address, metadata }) => {
      const location = locationAt(address, metadata?.location);
      if (location) {
        entries.set(location.id, id);
      }
    });
    return entries;
  }, [activities, lodgings]);
  const addedIds = useMemo(() => new Set([...addedHere, ...plannedAs.keys()]), [plannedAs, addedHere]);

  const toggleCategory = (key: string) => {
    setCategories((current) => (current.includes(key) ? current.filter((c) => c !== key) : [...current, key]));
    // What a category was narrowed to goes with it
    const own = CATEGORIES.find((category) => category.value === key)?.kinds.map((kind) => kind.value) || [];
    setKinds((current) => current.filter((kind) => !own.includes(kind)));
  };

  const onViewMoved = useCallback((moved: ExploreArea | null) => setViewArea(moved), []);

  const searchThisArea = () => {
    if (viewArea) {
      setArea(viewArea);
      setViewArea(null);
    }
  };

  // An empty box means everything again, at once
  const changeNameInput = (value: string) => {
    setNameInput(value);
    if (!value.trim()) {
      setName('');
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
    if (isStay(place)) {
      setNewStay(place);
      return;
    }
    setSavingId(place.id);
    try {
      await saveActivity(
        trip.id,
        { entityData: activityFromPlace(place, day, t('explorer_unknown_address', 'Address not known')) },
        []
      );
      setAddedHere((current) => new Set(current).add(place.id));
      await queryClient.invalidateQueries({ queryKey: ['listActivities', trip.id] });
    } catch (err) {
      showSaveErrorNotification({ error: err, title: t('activity_save_failed', 'Unable to save Activity') });
    } finally {
      setSavingId(null);
    }
  };

  return {
    destination,
    categories,
    toggleCategory,
    offered,
    active,
    kinds,
    setKinds,
    nameInput,
    setNameInput: changeNameInput,
    name,
    searchByName,
    area,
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
    plannedAs,
    savingId,
    addPlace,
    newStay,
    closeNewStay: () => setNewStay(null),
    // Gone when a search no longer finds it
    selection: selection && seen.has(selection.place.id) ? selection : null,
    select: (place: ExplorePlace, from: Selection['from']) => setSelection({ place, from }),
    unselect: () => setSelection(null),
    deselect: (id: string) => setSelection((current) => (current?.place.id === id ? null : current)),
  };
};

export type ExplorerState = ReturnType<typeof useExplorerState>;
