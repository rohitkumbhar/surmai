import { useQuery } from '@tanstack/react-query';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { getAirTrailStatus, listAirTrailLinks } from '@src/lib/api';

import type { AirTrailStatus } from '@src/types/airtrail.ts';

export const airTrailStatusKey = ['airtrailStatus'];
export const airTrailLinksKey = (tripId: string) => ['airtrailLinks', tripId];

/** Whether the user can use AirTrail now: it is on, they connected, and the server is in reach. */
export const useAirTrail = (): { status?: AirTrailStatus; ready: boolean; refetch: () => void } => {
  const { airtrailEnabled, offline } = useSurmaiContext();
  const { data: status, refetch } = useQuery({
    queryKey: airTrailStatusKey,
    queryFn: getAirTrailStatus,
    enabled: !!airtrailEnabled && !offline,
    staleTime: 5 * 60 * 1000,
  });
  return { status, ready: !!airtrailEnabled && !offline && !!status?.enabled && !!status.connected, refetch };
};

/** The flights of the trip the user linked to their AirTrail, with the AirTrail ids. */
export const useAirTrailLinks = (tripId: string) => {
  const { ready } = useAirTrail();
  const { data } = useQuery({
    queryKey: airTrailLinksKey(tripId),
    queryFn: () => listAirTrailLinks(tripId),
    enabled: ready,
  });
  return data?.links || {};
};
