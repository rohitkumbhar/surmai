import type { AlbumState } from '@src/types/photos.ts';
import type { TFunction } from 'i18next';

/** What is wrong with a link someone just pasted, and what to do about it. */
export const linkProblem = (state: AlbumState, server: string | undefined, t: TFunction): string | undefined => {
  switch (state) {
    case 'ok':
      return undefined;
    case 'not_a_link':
      return t(
        'photos_not_a_link',
        'This is not a shared link from Immich. In Immich, open the album, choose Share, and copy the link.'
      );
    case 'not_allowed':
      return t(
        'photos_server_not_allowed',
        'Albums on {{server}} cannot be used here. An administrator can allow it in the settings.',
        { server }
      );
    case 'link_ended':
      return t(
        'photos_link_ended',
        'Immich does not know this link. It may have expired or been removed. Create a new one in Immich.'
      );
    case 'password':
      return t(
        'photos_link_password',
        'This link asks for a password, which Surmai cannot give. Create a link without one.'
      );
    case 'not_an_album':
      return t('photos_link_not_album', 'This link is for single photos. Share the album instead.');
    default:
      return t('photos_unreachable', 'Immich does not answer at {{server}}. Try again later.', { server });
  }
};

/** Why an album that is on the trip shows no photos. */
export const albumProblem = (state: AlbumState, name: string, t: TFunction): string | undefined => {
  switch (state) {
    case 'ok':
      return undefined;
    case 'link_ended':
      return t('album_link_ended', 'The link to "{{name}}" no longer works. Paste a new one under Photo album.', {
        name,
      });
    case 'password':
      return t(
        'album_password',
        'The link to "{{name}}" now asks for a password. Paste one without it under Photo album.',
        {
          name,
        }
      );
    case 'not_an_album':
      return t('album_gone', 'The album "{{name}}" is no longer in Immich.', { name });
    case 'not_allowed':
      return t('album_not_allowed', 'The photo server of "{{name}}" is not allowed any more.', { name });
    default:
      return t('album_unreachable', 'The photos of "{{name}}" cannot be shown now, because Immich does not answer.', {
        name,
      });
  }
};
