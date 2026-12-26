import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { listTripAlbums, listTripPhotos } from '@src/lib/api';
import { getSavedTrip } from '@src/lib/offline/savedData.ts';

export const tripPhotosKey = (tripId: string) => ['tripPhotos', tripId];
export const tripAlbumsKey = (tripId: string) => ['tripAlbums', tripId];

/** The photos of a trip, when this server has photos at all. */
export const useTripPhotos = (tripId: string) => {
  const { photosEnabled, offline } = useSurmaiContext();
  return useQuery({
    queryKey: tripPhotosKey(tripId),
    queryFn: () => listTripPhotos(tripId),
    enabled: !!photosEnabled && !offline,
    // The server asks Immich again after as long
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
};

/** The albums of a trip and who added them, which does not need Immich. */
export const useTripAlbums = (tripId: string) => {
  const { photosEnabled, offline } = useSurmaiContext();
  return useQuery({
    queryKey: tripAlbumsKey(tripId),
    queryFn: () => listTripAlbums(tripId),
    enabled: !!photosEnabled && !offline,
  });
};

/** Call after the albums of a trip changed. */
export const useRefreshAlbums = () => {
  const queryClient = useQueryClient();
  return async (tripId: string) => {
    const keys = [tripAlbumsKey(tripId), tripPhotosKey(tripId), ['tripsWithAlbums']];
    // A first load that is still running would be joined rather than repeated,
    // and bring what there was before the change
    await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
};

/** Offline: the names of the albums whose photos would be there with a connection. */
export const useSavedAlbums = (tripId: string) => {
  const { photosEnabled, offline } = useSurmaiContext();
  return useQuery({
    queryKey: ['savedTripAlbums', tripId],
    queryFn: async () => (await getSavedTrip(tripId))?.albums || [],
    enabled: !!photosEnabled && !!offline,
  });
};
