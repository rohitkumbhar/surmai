import type { QueryClient } from '@tanstack/react-query';

// Queries that span trips, such as the Travel Board's, and may include these
const ACROSS_TRIPS = new Set([
  'trips',
  'upcoming_trips',
  'past_trips',
  'all_trips_meta',
  'expenses',
  'transportations',
  'lodgings',
  'activities',
]);

/** Fetches again what is shown of these trips, and nothing else. */
export const refreshTrips = (queryClient: QueryClient, tripIds: Iterable<string>) => {
  const ids = new Set(tripIds);
  if (ids.size === 0) return Promise.resolve();
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      ACROSS_TRIPS.has(String(queryKey[0])) || queryKey.some((part) => typeof part === 'string' && ids.has(part)),
  });
};
