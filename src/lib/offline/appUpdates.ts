/// <reference types="vite-plugin-pwa/react" />
import { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

import { SAVED_EVENT } from '@src/lib/notifications.tsx';

/*
  The server serves the app, so a page loaded fresh always matches it. A page
  left open while the server is upgraded keeps running the old code, so the
  app checks for a new version whenever it is looked at again, comes back
  online, and once an hour. The service worker is in autoUpdate mode: when a
  new version is found it takes over and the page reloads, once, with nothing
  to click. It waits until nothing typed would be lost. Changes made offline
  are kept on the device and sent after.

  This is vite-plugin-pwa's own update helper and its periodic check, see
  https://vite-pwa-org.netlify.app/guide/periodic-sw-updates
*/

const CHECK_EVERY_MS = 60 * 60 * 1000;

/** How long the page has to be left alone before it reloads by itself. */
const IDLE_MS = 5000;

/** How often a page that is waiting to reload looks whether it can. */
const RETRY_MS = 200;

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

/**
 * Notes what is being worked on, from the moment the app starts. Gives a
 * function telling whether a reload now would lose or interrupt something: a
 * dialog is open, a field or form that was used is still on the page, or the
 * page was touched a moment ago.
 *
 * A new version takes the old one's files away, so while the reload waits, a
 * screen that was not opened before cannot load its code and shows an error.
 * Reloading is then what the person needs, however recently they touched the
 * page. Anything half typed that is still there keeps the reload waiting.
 *
 * A form that stays on the page after it was saved, such as the profile, no
 * longer counts as used, unless it was changed again while it was saving.
 */
export const watchActivity = () => {
  const used = new Set<Element>();
  let lastTouch = -Infinity;
  let codeMissing = false;
  // The form that was just submitted, until something else is touched
  let submitted: Element | undefined;

  // Saved, cancelled or left: the element has gone with its form or page.
  // Holding on to it would keep the whole form in memory.
  const forgetGone = () => used.forEach((element) => element.isConnected || used.delete(element));

  const note = (event: Event) => {
    lastTouch = Date.now();
    submitted = undefined;
    forgetGone();
    if (!(event.target instanceof Element)) {
      return;
    }
    // A box that is saved as it is ticked leaves nothing to lose
    if (event.target.closest('[data-saves-itself]')) {
      return;
    }
    if (event.type === 'input' || event.type === 'change') {
      used.add(event.target);
    }
    // Selects, date pickers and switches do not all send input events
    const form = event.target.closest('form');
    if (form) {
      used.add(form);
    }
  };
  const events = ['pointerdown', 'keydown', 'input', 'change'];
  events.forEach((name) => document.addEventListener(name, note, true));

  // Sent by Vite when the code of a screen cannot be loaded
  const noteMissingCode = () => {
    codeMissing = true;
  };
  window.addEventListener('vite:preloadError', noteMissingCode);

  const noteSubmit = (event: Event) => {
    submitted = event.target instanceof Element ? event.target : undefined;
  };
  const noteSaved = () => {
    used.forEach((element) => submitted?.contains(element) && used.delete(element));
    submitted = undefined;
  };
  document.addEventListener('submit', noteSubmit, true);
  window.addEventListener(SAVED_EVENT, noteSaved);

  const busy = () => {
    forgetGone();
    if (used.size > 0 || document.querySelector('[role="dialog"]') !== null) {
      return true;
    }
    return !codeMissing && Date.now() - lastTouch < IDLE_MS;
  };
  const stop = () => {
    events.forEach((name) => document.removeEventListener(name, note, true));
    window.removeEventListener('vite:preloadError', noteMissingCode);
    document.removeEventListener('submit', noteSubmit, true);
    window.removeEventListener(SAVED_EVENT, noteSaved);
  };

  return { busy, stop };
};

/** Reloads as soon as the page is not busy, which is usually at once. */
export const reloadWhenIdle = (busy: () => boolean, reload: () => void) => {
  if (!busy()) {
    reload();
    return;
  }
  const timer = setInterval(() => {
    if (!busy()) {
      clearInterval(timer);
      reload();
    }
  }, RETRY_MS);
};

/** Keeps the app the version the server serves. */
export const useAppUpdates = () => {
  const [activity] = useState(watchActivity);
  useRegisterSW({
    onRegisteredSW(swUrl, registration) {
      if (registration) {
        watchForUpdates(swUrl, registration);
      }
    },
    onNeedReload() {
      reloadWhenIdle(activity.busy, () => window.location.reload());
    },
  });
};
