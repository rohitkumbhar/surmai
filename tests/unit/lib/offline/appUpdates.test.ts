import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchForUpdates } from '@src/lib/offline/appUpdates';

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
