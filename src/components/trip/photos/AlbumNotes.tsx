import { Alert, Text } from '@mantine/core';
import { IconPhoto } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useTripAlbums } from '@src/components/trip/photos/useTripPhotos.ts';

import type { User } from '@src/types/auth.ts';
import type { Trip } from '@src/types/trips.ts';

/** Before inviting someone: they will see the photos as well. */
export const AlbumsNote = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const { data: albums = [] } = useTripAlbums(trip.id);
  if (albums.length === 0) return null;
  return (
    <Alert variant="light" icon={<IconPhoto size={18} />} mb="sm">
      <Text size="sm">
        {t('invite_sees_photos', 'Whoever joins also sees the photos on this trip: {{albums}}.', {
          albums: albums.map((album) => album.name).join(', '),
        })}
      </Text>
    </Alert>
  );
};

/** Before removing someone: their albums leave with them. */
export const AlbumsOfUserNote = ({ trip, user }: { trip: Trip; user: User }) => {
  const { t } = useTranslation();
  const { data: albums = [] } = useTripAlbums(trip.id);
  const theirs = albums.filter((album) => album.addedBy === user.id);
  if (theirs.length === 0) return null;
  return (
    <Text size="sm" mt="xs">
      {t('remove_takes_albums', 'The photo albums they added are taken off the trip: {{albums}}.', {
        albums: theirs.map((album) => album.name).join(', '),
      })}
    </Text>
  );
};
