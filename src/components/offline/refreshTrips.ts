import type { QueryClient, QueryFilters } from '@tanstack/react-query';

/**
 * Fetches these queries again. A query's first read can still be running,
 * already answered by the server from before a change, and invalidating alone
 * would keep that answer, so it is stopped and read again as well.
 */
export const refreshQueries = async (queryClient: QueryClient, filters: QueryFilters) => {
  await queryClient.cancelQueries(filters);
  await queryClient.invalidateQueries(filters);
};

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
  return refreshQueries(queryClient, {
    predicate: ({ queryKey }) =>
      ACROSS_TRIPS.has(String(queryKey[0])) || queryKey.some((part) => typeof part === 'string' && ids.has(part)),
  });
};
