import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { subscribeReachable } from '@src/lib/offline/connectivity.ts';
import { saveAllTrips } from '@src/lib/offline/sync.ts';

const save = () => saveAllTrips().catch((error) => console.log('Could not save trips for offline use', error));

/** Saves trips when the app starts, and catches up when the server returns. */
export const useOfflineSync = (userId: string | undefined) => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    save();
    return subscribeReachable((reachable) => {
      if (reachable) {
        queryClient.invalidateQueries();
        save();
      }
    });
  }, [userId, queryClient]);
};
