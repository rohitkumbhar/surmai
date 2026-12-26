import dayjs from 'dayjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  photosByDay,
  photosInOrder,
  setTripWithoutPhotos,
  thumbnailsThatFit,
  tripsWithoutPhotos,
} from '@src/lib/tripPhotos.ts';

import type { AlbumState, TripAlbumPhotos } from '@src/types/photos.ts';

const album = (id: string, photos: [string, string][], state: AlbumState = 'ok'): TripAlbumPhotos => ({
  id,
  name: `Album ${id}`,
  state,
  photos: photos.map(([photoId, takenAt]) => ({ id: photoId, takenAt })),
});

describe('photosInOrder', () => {
  it('puts the photos of all albums in the order they were taken, each once', () => {
    const photos = photosInOrder([
      album('a', [
        ['1', '2026-05-12T10:00:00'],
        ['2', '2026-05-13T09:00:00'],
      ]),
      album('b', [
        ['3', '2026-05-12T08:00:00'],
        ['2', '2026-05-13T09:00:00'],
      ]),
      album('c', [], 'link_ended'),
    ]);
    expect(photos.map(({ id, albumId }) => [id, albumId])).toEqual([
      ['3', 'b'],
      ['1', 'a'],
      ['2', 'a'],
    ]);
  });
});

describe('photosByDay', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  // The days come from the itinerary, which makes them with the browser's clock
  it.each(['Pacific/Auckland', 'America/Los_Angeles', 'UTC', 'Asia/Kolkata'])('is the same in %s', (timezone) => {
    process.env.TZ = timezone;
    const days = [0, 1].map((n) => dayjs('2026-05-12').add(n, 'day').format('YYYY-MM-DD'));
    const { byDay, other } = photosByDay(
      photosInOrder([
        album('a', [
          ['first', '2026-05-12T00:00:00'],
          ['last', '2026-05-12T23:59:59'],
          ['next', '2026-05-13T00:00:01'],
          ['home', '2026-05-14T00:00:00'],
        ]),
      ]),
      days
    );
    expect(byDay.get('2026-05-12')?.map(({ id }) => id)).toEqual(['first', 'last']);
    expect(byDay.get('2026-05-13')?.map(({ id }) => id)).toEqual(['next']);
    expect(other.map(({ id }) => id)).toEqual(['home']);
  });
});

describe('thumbnailsThatFit', () => {
  it.each([
    // width, photos, shown
    [72, 1, 1],
    [384, 5, 5],
    [384, 6, 4],
    [383, 5, 3],
    [10, 1, 1],
    [10, 3, 0],
  ])('in %i pixels, %i photos show as %i', (width, count, shown) => {
    expect(thumbnailsThatFit(width, count, 72, 6)).toBe(shown);
  });
});

describe('trips without photos', () => {
  let saved: Record<string, string>;
  beforeEach(() => {
    saved = {};
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved[key] ?? null,
      setItem: (key: string, value: string) => (saved[key] = value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are remembered on the device', () => {
    expect(tripsWithoutPhotos()).toEqual([]);
    setTripWithoutPhotos('a');
    setTripWithoutPhotos('b');
    setTripWithoutPhotos('a');
    expect(tripsWithoutPhotos()).toEqual(['b', 'a']);
  });

  it.each(['nonsense', '{"a":1}', '[1,null]'])('are none when the storage holds %s', (value) => {
    saved['surmai-no-photo-album'] = value;
    expect(tripsWithoutPhotos()).toEqual([]);
  });

  it('does without storage', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    expect(() => setTripWithoutPhotos('a')).not.toThrow();
    expect(tripsWithoutPhotos()).toEqual([]);
  });
});
