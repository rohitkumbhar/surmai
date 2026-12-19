import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { isReachable, subscribeReachable } from '@src/lib/offline/connectivity.ts';
import { getConflicts, getOutbox, reloadOutbox, subscribeOutbox } from '@src/lib/offline/outbox.ts';
import { saveAllTrips } from '@src/lib/offline/sync.ts';
import { syncChanges } from '@src/lib/offline/upload.ts';

/** How often to try again while changes are waiting and the server can be reached. */
const RETRY_MS = 60_000;

const save = () => saveAllTrips().catch((error) => console.log('Could not save trips for offline use', error));

/**
 * Sends changes made offline and saves trips when the app starts, and again
 * when the server returns. Changes go first, so that the trips saved
 * afterwards include them.
 */
export const useOfflineSync = (userId: string | undefined) => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;

    const catchUp = async ({ refetch }: { refetch: boolean }) => {
      await reloadOutbox();
      const pending = (await getOutbox()).length > 0;
      await syncChanges().catch((error) => console.log('Could not send changes', error));
      if (refetch || pending) await queryClient.invalidateQueries();
      await save();
    };
    void catchUp({ refetch: false });

    // What the server answered shows once the changes are no longer waiting
    let waiting = 0;
    let conflicts = 0;
    const unsubscribeOutbox = subscribeOutbox(() => {
      void Promise.all([getOutbox(), getConflicts()]).then(([outbox, found]) => {
        if (outbox.length < waiting || found.length !== conflicts) void queryClient.invalidateQueries();
        waiting = outbox.length;
        conflicts = found.length;
      });
    });

    const unsubscribeReachable = subscribeReachable((reachable) => {
      if (reachable) void catchUp({ refetch: true });
    });

    // A change the server failed to take, for example while it restarted, is sent again
    const retry = () => {
      if (isReachable() && waiting > 0) void syncChanges();
    };
    const onVisible = () => document.visibilityState === 'visible' && retry();
    const timer = setInterval(retry, RETRY_MS);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      unsubscribeOutbox();
      unsubscribeReachable();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, queryClient]);
};
