/// <reference types="vite-plugin-pwa/react" />
import { useRegisterSW } from 'virtual:pwa-register/react';

/*
  The server serves the app, so a page loaded fresh always matches it. A page
  left open while the server is upgraded keeps running the old code, so the
  app checks for a new version whenever it is looked at again, comes back
  online, and once an hour. The service worker is in autoUpdate mode: when a
  new version is found it takes over and the page reloads, once, with nothing
  to click. Changes made offline are kept on the device and sent after.

  This is vite-plugin-pwa's own update helper and its periodic check, see
  https://vite-pwa-org.netlify.app/guide/periodic-sw-updates
*/

const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Starts checking for a new version of the app. Gives a function that stops.
 */
export const watchForUpdates = (swUrl: string, registration: ServiceWorkerRegistration) => {
  const check = async () => {
    if (registration.installing || !navigator.onLine) {
      return;
    }
    try {
      // Ask the server first, so being offline is not an error
      const response = await fetch(swUrl, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
      if (response.status === 200) {
        await registration.update();
      }
    } catch {
      // Offline or the server is down: try again next time
    }
  };

  const whenVisible = () => {
    if (document.visibilityState === 'visible') {
      void check();
    }
  };

  document.addEventListener('visibilitychange', whenVisible);
  window.addEventListener('online', check);
  const timer = setInterval(check, CHECK_EVERY_MS);

  return () => {
    document.removeEventListener('visibilitychange', whenVisible);
    window.removeEventListener('online', check);
    clearInterval(timer);
  };
};

/** Keeps the app the version the server serves. */
export const useAppUpdates = () => {
  useRegisterSW({
    onRegisteredSW(swUrl, registration) {
      if (registration) {
        watchForUpdates(swUrl, registration);
      }
    },
  });
};
