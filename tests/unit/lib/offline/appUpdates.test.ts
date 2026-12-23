import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import { reloadWhenIdle, watchActivity, watchForUpdates } from '@src/lib/offline/appUpdates';

const swUrl = '/sw.js';

const registration = () => ({ installing: null, update: vi.fn().mockResolvedValue(undefined) });

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

const setOnline = (online: boolean) => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
};

describe('watchForUpdates', () => {
  let stop: () => void = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    setOnline(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }));
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('checks for a new version when the app is looked at again', async () => {
    const r = registration();
    stop = watchForUpdates(swUrl, r as unknown as ServiceWorkerRegistration);

    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.update).not.toHaveBeenCalled();

    setVisibility('visible');
    await vi.waitFor(() => expect(r.update).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith(swUrl, expect.objectContaining({ cache: 'no-store' }));
  });

  it('checks when the connection comes back, and every hour', async () => {
    const r = registration();
    stop = watchForUpdates(swUrl, r as unknown as ServiceWorkerRegistration);

    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(r.update).toHaveBeenCalledTimes(1));

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    await vi.waitFor(() => expect(r.update).toHaveBeenCalledTimes(2));
  });

  it('does not check while offline or while a new version is installing', async () => {
    const r = registration();
    stop = watchForUpdates(swUrl, r as unknown as ServiceWorkerRegistration);

    setOnline(false);
    setVisibility('visible');
    setOnline(true);
    Object.assign(r, { installing: {} });
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(1000);

    expect(fetch).not.toHaveBeenCalled();
    expect(r.update).not.toHaveBeenCalled();
  });

  it('keeps going when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const r = registration();
    stop = watchForUpdates(swUrl, r as unknown as ServiceWorkerRegistration);

    setVisibility('visible');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(r.update).not.toHaveBeenCalled();
  });

  it('stops checking when stopped', async () => {
    const r = registration();
    watchForUpdates(swUrl, r as unknown as ServiceWorkerRegistration)();

    setVisibility('visible');
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(r.update).not.toHaveBeenCalled();
  });
});

describe('reloading into a new version', () => {
  let activity: ReturnType<typeof watchActivity>;
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    reload.mockClear();
    document.body.innerHTML = '<main></main>';
    activity = watchActivity();
  });

  afterEach(() => {
    activity.stop();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const add = (html: string) => {
    document.querySelector('main')!.innerHTML = html;
  };
  const type = (selector: string) =>
    document.querySelector(selector)!.dispatchEvent(new Event('input', { bubbles: true }));

  it('happens at once when nothing is being done', () => {
    reloadWhenIdle(activity.busy, reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for a half-filled form, however long it is left', async () => {
    add('<form><input /></form>');
    type('input');
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    reloadWhenIdle(activity.busy, reload);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(reload).not.toHaveBeenCalled();

    // Saved or cancelled
    add('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for a choice made in a form without typing', () => {
    add('<form><button type="button">Pick a date</button></form>');
    document.querySelector('button')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(60_000);
    expect(activity.busy()).toBe(true);
  });

  it('does not wait for a box that is saved as it is ticked', () => {
    add('<input type="checkbox" data-saves-itself />');
    document.querySelector('input')!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(activity.busy()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(activity.busy()).toBe(false);
  });

  it('waits for an open dialog', async () => {
    add('<div role="dialog">Delete trip?</div>');
    reloadWhenIdle(activity.busy, reload);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).not.toHaveBeenCalled();

    add('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits until the page has been left alone for a moment', async () => {
    document.querySelector('main')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    reloadWhenIdle(activity.busy, reload);
    await vi.advanceTimersByTimeAsync(4000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not wait when a screen cannot load its code, which the new version took away', async () => {
    document.querySelector('main')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    reloadWhenIdle(activity.busy, reload);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.advanceTimersByTimeAsync(200);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a half-filled form even when code cannot be loaded', async () => {
    add('<form><input /></form>');
    type('input');
    reloadWhenIdle(activity.busy, reload);
    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).not.toHaveBeenCalled();

    // The form was left for the screen that could not load
    add('');
    await vi.advanceTimersByTimeAsync(200);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  const submit = (selector: string) =>
    document.querySelector(selector)!.dispatchEvent(new Event('submit', { bubbles: true }));
  const saved = () => showSaveSuccessNotification({ title: 'Saved', message: 'Saved' });

  it('does not wait for a form that was saved and stays on the page', async () => {
    add('<form><input /></form>');
    type('input');
    submit('form');
    await vi.advanceTimersByTimeAsync(10_000);
    // Not saved yet, or it failed
    expect(activity.busy()).toBe(true);

    saved();
    expect(activity.busy()).toBe(false);
  });

  it('waits for a form that was changed again while it was saving', async () => {
    add('<form><input /></form>');
    type('input');
    submit('form');
    type('input');
    saved();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(activity.busy()).toBe(true);
  });

  it('waits for a used form when another one is saved', async () => {
    add('<form id="a"><input /></form><form id="b"><input /></form>');
    type('#a input');
    type('#b input');
    submit('#b');
    saved();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(activity.busy()).toBe(true);
  });

  it('does not reload over missing code when there is no new version', async () => {
    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).not.toHaveBeenCalled();
  });
});
