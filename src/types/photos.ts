/** What can be the matter with an album, or with a link someone pasted. */
export type AlbumState =
  | 'ok'
  | 'unreachable'
  | 'link_ended'
  | 'password'
  | 'not_an_album'
  | 'not_allowed'
  | 'not_a_link';

export type TripAlbum = {
  id: string;
  trip: string;
  name: string;
  server: string;
  addedBy: string;
  addedByName?: string;
};

export type FoundAlbum = {
  state: AlbumState;
  server?: string;
  name?: string;
  count?: number;
  /** The days of the first and last photo, as YYYY-MM-DD */
  from?: string;
  to?: string;
  alreadyAdded?: boolean;
  people?: string[];
};

export type AlbumPhoto = {
  id: string;
  /** When it was taken by the clock on the wall there, without a time zone */
  takenAt: string;
  video?: boolean;
  width?: number;
  height?: number;
};

export type TripAlbumPhotos = {
  id: string;
  name: string;
  state: AlbumState;
  photos: AlbumPhoto[];
  /** There are more photos than these */
  more?: boolean;
};

export type PhotoSize = 'thumbnail' | 'preview';

export type ImmichServer = { url: string; internalUrl: string };

export type ImmichSettings = { mode: 'off' | 'listed'; servers: ImmichServer[] };
