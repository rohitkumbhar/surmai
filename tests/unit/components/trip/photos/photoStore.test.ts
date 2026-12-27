import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PhotoStore from '@src/components/trip/photos/photoStore.ts';
import type { TripPhoto } from '@src/lib/tripPhotos.ts';

const { fetchTripPhoto } = vi.hoisted(() => ({ fetchTripPhoto: vi.fn() }));
vi.mock('@src/lib/api', () => ({ fetchTripPhoto }));

const photo = (id: number): TripPhoto => ({
  id: String(id),
  takenAt: '2026-05-12T10:00:00',
  albumId: 'album',
  albumName: 'Lisbon',
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('loadPhoto', () => {
  let answers: { resolve: (blob: Blob) => void; reject: (error: Error) => void }[];
  let loadPhoto: typeof PhotoStore.loadPhoto;
  const revoked = vi.fn();

  beforeEach(async () => {
    answers = [];
    revoked.mockReset();
    fetchTripPhoto.mockReset();
    fetchTripPhoto.mockImplementation(() => new Promise<Blob>((resolve, reject) => answers.push({ resolve, reject })));
    let urls = 0;
    URL.createObjectURL = () => `blob:${urls++}`;
    URL.revokeObjectURL = revoked;
    vi.resetModules();
    ({ loadPhoto } = await import('@src/components/trip/photos/photoStore.ts'));
  });

  it('asks for a few at a time, and skips the ones nobody waits for any more', async () => {
    let onPage = true;
    const loads = Array.from({ length: 10 }, (_, i) =>
      loadPhoto('trip', photo(i), 'thumbnail', () => i !== 7 || onPage)
    );
    const skipped = expect(loads[7]).rejects.toThrow();
    expect(fetchTripPhoto).toHaveBeenCalledTimes(6);

    onPage = false;
    answers.slice(0, 6).forEach(({ resolve }) => resolve(new Blob()));
    await settle();
    expect(fetchTripPhoto.mock.calls.map((call) => call[2])).toEqual(['0', '1', '2', '3', '4', '5', '6', '8', '9']);
    await skipped;
  });

  it('keeps loading one that someone else still waits for', async () => {
    const busy = Array.from({ length: 6 }, (_, i) => loadPhoto('trip', photo(i), 'thumbnail', () => true));
    // As when a component is taken away and put back, which React does while developing
    const first = loadPhoto('trip', photo(9), 'thumbnail', () => false);
    const second = loadPhoto('trip', photo(9), 'thumbnail', () => true);
    answers.forEach(({ resolve }) => resolve(new Blob()));
    await Promise.all(busy);
    await settle();
    answers[6].resolve(new Blob());
    await expect(second).resolves.toBe(await first);
  });

  it('loads each one once, and again after it failed', async () => {
    const failed = loadPhoto('trip', photo(1), 'thumbnail', () => true);
    answers[0].reject(new Error('HTTP 404'));
    await expect(failed).rejects.toThrow('HTTP 404');
    await settle();

    const again = loadPhoto('trip', photo(1), 'thumbnail', () => true);
    answers[1].resolve(new Blob());
    const url = await again;
    await expect(loadPhoto('trip', photo(1), 'thumbnail', () => true)).resolves.toBe(url);
    expect(fetchTripPhoto).toHaveBeenCalledTimes(2);
  });

  it('does not make the large picture wait, and gives up old ones', async () => {
    Array.from({ length: 8 }, (_, i) => void loadPhoto('trip', photo(i), 'thumbnail', () => true).catch(() => {}));
    expect(fetchTripPhoto).toHaveBeenCalledTimes(6);
    fetchTripPhoto.mockImplementation(async () => new Blob());
    for (let i = 0; i < 25; i++) await loadPhoto('trip', photo(i), 'preview', () => true);
    await settle();
    expect(revoked).toHaveBeenCalledTimes(1);
    expect(revoked).toHaveBeenCalledWith('blob:0');
  });
});
