import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  activityFromPlace,
  CATEGORY_KEYS,
  DEFAULT_RADIUS,
  explorableDestinations,
} from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { explorePlaces, listActivities, saveActivity } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { ExploreArea, ExplorePlace } from '@src/lib/api';
import type { Activity, Trip } from '@src/types/trips.ts';

const DEFAULT_CATEGORIES = ['attractions', 'culture', 'outdoors'];

export const useExplorerState = (trip: Trip, opened: boolean, onSuccess: () => void) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const destinations = useMemo(() => explorableDestinations(trip), [trip]);

  const [destinationId, setDestinationId] = useState<string | null>(destinations[0]?.id ?? null);
  const [area, setArea] = useState<ExploreArea | null>(
    destinations[0] ? { destinationId: destinations[0].id, radius: DEFAULT_RADIUS } : null
  );
  // The area the map shows after the user moved it, until they search it
  const [viewArea, setViewArea] = useState<ExploreArea | null>(null);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [nameInput, setNameInput] = useState('');
  const [name, setName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [addedHere, setAddedHere] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<[number, number] | null>(null);

  const destination = destinations.find((d) => d.id === destinationId) || null;

  // One search per category: each is smaller for the Overpass server, and
  // turning a category on or off only asks for that one
  const searches = useQueries({
    queries: CATEGORY_KEYS.filter((key) => categories.includes(key)).map((category) => ({
      queryKey: ['explorePlaces', trip.id, area, name, category],
      queryFn: () => explorePlaces(trip.id, { area: area!, categories: [category], name }),
      enabled: opened && !!area,
      staleTime: 10 * 60 * 1000,
      retry: false,
    })),
  });
  const isFetching = searches.some((search) => search.isFetching);
  const error = searches.find((search) => search.error)?.error || null;
  const seen = new Set<string>();
  const places = searches
    .flatMap((search) => search.data || [])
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

  const toggleCategory = (key: string) =>
    setCategories((current) => (current.includes(key) ? current.filter((c) => c !== key) : [...current, key]));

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
    nameInput,
    setNameInput,
    name,
    searchByName,
    viewMoved: !!viewArea,
    onViewMoved,
    searchThisArea,
    places,
    isFetching,
    error,
    addedIds,
    savingId,
    addPlace,
    focus,
    setFocus,
  };
};

export type ExplorerState = ReturnType<typeof useExplorerState>;
