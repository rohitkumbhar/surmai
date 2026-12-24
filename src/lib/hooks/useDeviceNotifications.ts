import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { keepPush } from '@src/lib/pushDevice.ts';

type WorkerMessage = { type?: string; url?: string };

/**
 * The open app's side of notifications: goes to the page of one that was
 * clicked, and shows the news when one arrives while the app is open.
 */
export const useDeviceNotifications = () => {
  const { pushNotificationsEnabled, offline } = useSurmaiContext();
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const userId = user?.id;

  useEffect(() => {
    if (!userId || offline) return;
    // Also with notifications off on this server: a subscription of someone
    // who used this browser before is ended either way
    keepPush(userId).catch((error) => console.log('Could not check the notifications of this device', error));
  }, [userId, offline, pushNotificationsEnabled]);

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const receive = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data?.type === 'surmai-open' && data.url) {
        const { origin, pathname, search, hash } = new URL(data.url, window.location.origin);
        if (origin === window.location.origin) navigate({ pathname, search, hash });
      }
      if (data?.type === 'surmai-notification') {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['listInvitations'] });
        const [, tripId] = /^\/trips\/([a-z0-9]+)/.exec(data.url || '') || [];
        if (tripId) void refreshTrips(queryClient, [tripId]);
      }
    };
    worker.addEventListener('message', receive);
    return () => worker.removeEventListener('message', receive);
  }, [navigate, queryClient]);
};
