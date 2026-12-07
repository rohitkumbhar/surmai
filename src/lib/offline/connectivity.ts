import { useSyncExternalStore } from 'react';

/**
 * Whether the Surmai server can be reached. navigator.onLine only says there is
 * a network, which for a self-hosted server behind a VPN or on a home LAN is
 * often not enough.
 */
const RETRY_MS = 10_000;

let reachable = typeof navigator === 'undefined' || navigator.onLine !== false;
let retryTimer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<(reachable: boolean) => void>();

export const isReachable = () => reachable;

export const subscribeReachable = (listener: (reachable: boolean) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const setReachable = (value: boolean) => {
  if (value) {
    clearInterval(retryTimer);
    retryTimer = undefined;
  } else if (!retryTimer) {
    retryTimer = setInterval(() => void checkServer(), RETRY_MS);
  }

  if (value !== reachable) {
    reachable = value;
    listeners.forEach((listener) => listener(value));
  }
};

export const checkServer = async () => {
  if (navigator.onLine === false) {
    setReachable(false);
    return;
  }
  try {
    const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    setReachable(response.ok);
  } catch {
    setReachable(false);
  }
};

export const watchConnectivity = () => {
  window.addEventListener('offline', () => setReachable(false));
  window.addEventListener('online', () => void checkServer());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkServer();
    }
  });
  void checkServer();
};

export const useReachable = () => useSyncExternalStore(subscribeReachable, isReachable);
