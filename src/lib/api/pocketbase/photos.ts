import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { AlbumState, FoundAlbum, PhotoSize, TripAlbum, TripAlbumPhotos } from '@src/types/photos.ts';

const postJson = (body: object) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** The albums of a trip, without their photos or the links they came from. */
export const listTripAlbums = (tripId: string): Promise<TripAlbum[]> =>
  pb
    .collection('trip_albums')
    .getFullList<TripAlbum>({ filter: pb.filter('trip = {:tripId}', { tripId }), sort: 'created' });

/** Which of these trips have an album. */
export const listTripsWithAlbums = async (tripIds: string[]): Promise<string[]> => {
  if (tripIds.length === 0) return [];
  const filter = tripIds.map((id) => pb.filter('trip = {:id}', { id })).join(' || ');
  const albums = await pb.collection('trip_albums').getFullList<TripAlbum>({ filter, fields: 'trip' });
  return albums.map((album) => album.trip);
};

/** What a pasted link opens. Nothing is saved. */
export const checkAlbumLink = (tripId: string, link: string) =>
  pb.send<FoundAlbum>(`/api/surmai/trip/${tripId}/albums/check`, postJson({ link }));

export const addTripAlbum = (tripId: string, link: string) =>
  pb.send<{ state: AlbumState }>(`/api/surmai/trip/${tripId}/albums`, postJson({ link }));

export const removeTripAlbum = (albumId: string) => pb.collection('trip_albums').delete(albumId);

export const listTripPhotos = async (tripId: string): Promise<TripAlbumPhotos[]> =>
  (await pb.send<{ albums: TripAlbumPhotos[] }>(`/api/surmai/trip/${tripId}/photos`, { method: 'GET' })).albums;

/**
 * One picture. An <img> cannot send who is asking, so it is fetched here and
 * shown from memory.
 */
export const fetchTripPhoto = async (tripId: string, albumId: string, photoId: string, size: PhotoSize) => {
  const response = await fetch(pb.buildURL(`/api/surmai/trip/${tripId}/albums/${albumId}/photos/${photoId}/${size}`), {
    headers: { Authorization: pb.authStore.token },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
};

export type ImmichServerCheck = { reachable: boolean; error?: string; version?: string; supported?: boolean };

/** Asks a server for its version, for an administrator. */
export const checkImmichServer = (server: { url: string; internalUrl: string }) =>
  pbAdmin.send<ImmichServerCheck>('/api/surmai/settings/immich/check', postJson(server));
