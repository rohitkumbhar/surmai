import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { isReachable, subscribeReachable } from '@src/lib/offline/connectivity.ts';
import { getConflicts, getOutbox, reloadOutbox, subscribeOutbox } from '@src/lib/offline/outbox.ts';
import { saveAllTrips } from '@src/lib/offline/sync.ts';
import { getSyncState, subscribeSyncState, syncChanges } from '@src/lib/offline/upload.ts';

import type { Change, Conflict } from '@src/lib/offline/outbox.ts';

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

    // What the server answered shows once the changes are no longer waiting.
    // The trips they belong to are fetched again once, after the sync.
    const dirty = new Set<string>();
    const refresh = () => {
      if (getSyncState().syncing || dirty.size === 0) return;
      const tripIds = [...dirty];
      dirty.clear();
      void refreshTrips(queryClient, tripIds);
    };

    const catchUp = async ({ refetch }: { refetch: boolean }) => {
      await reloadOutbox();
      await syncChanges().catch((error) => console.log('Could not send changes', error));
      if (refetch) {
        // Back online: anything may have changed meanwhile, which covers the synced trips too
        dirty.clear();
        await queryClient.invalidateQueries();
      }
      await save();
    };
    void catchUp({ refetch: false });

    let waiting: Change[] = [];
    let conflicts: Conflict[] = [];
    const unsubscribeOutbox = subscribeOutbox(() => {
      void Promise.all([getOutbox(), getConflicts()]).then(([outbox, found]) => {
        const still = new Set(outbox.map((change) => change.id));
        waiting.filter((change) => !still.has(change.id)).forEach((change) => dirty.add(change.tripId));
        const known = new Set(conflicts.map((conflict) => conflict.id));
        const now = new Set(found.map((conflict) => conflict.id));
        [
          ...conflicts.filter((conflict) => !now.has(conflict.id)),
          ...found.filter((conflict) => !known.has(conflict.id)),
        ].forEach((conflict) => dirty.add(conflict.change.tripId));
        waiting = outbox;
        conflicts = found;
        refresh();
      });
    });
    const unsubscribeSyncState = subscribeSyncState(refresh);

    const unsubscribeReachable = subscribeReachable((reachable) => {
      if (reachable) void catchUp({ refetch: true });
    });

    // A change the server failed to take, for example while it restarted, is sent again
    const retry = () => {
      if (isReachable() && waiting.length > 0) void syncChanges();
    };
    const onVisible = () => document.visibilityState === 'visible' && retry();
    const timer = setInterval(retry, RETRY_MS);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      unsubscribeOutbox();
      unsubscribeSyncState();
      unsubscribeReachable();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, queryClient]);
};
