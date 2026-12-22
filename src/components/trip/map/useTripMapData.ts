import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { buildTripMapData } from '@src/components/trip/map/tripMapData.ts';
import { listActivities, listLodgings, listTransportations } from '@src/lib/api';

import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';

/** Loads a trip's entries and works out what its map shows. */
export const useTripMapData = (tripId: string, enabled = true) => {
  // The same queries as the Organization tab, so each tab reuses what the other loaded
  const { data: transportations, isPending: transportationsPending } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId),
    enabled,
  });
  const { data: lodgings, isPending: lodgingsPending } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', tripId],
    queryFn: () => listLodgings(tripId),
    enabled,
  });
  const { data: activities, isPending: activitiesPending } = useQuery<Activity[]>({
    queryKey: ['listActivities', tripId],
    queryFn: () => listActivities(tripId),
    enabled,
  });

  const mapData = useMemo(
    () => buildTripMapData({ transportations, lodgings, activities }),
    [transportations, lodgings, activities]
  );

  return { mapData, loading: transportationsPending || lodgingsPending || activitiesPending };
};
