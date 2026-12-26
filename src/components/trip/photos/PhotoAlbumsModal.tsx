import { Alert, Button, Card, Group, Loader, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertCircle, IconPhoto } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { albumProblem, linkProblem } from '@src/components/trip/photos/albumProblem.ts';
import { useRefreshAlbums, useTripAlbums, useTripPhotos } from '@src/components/trip/photos/useTripPhotos.ts';
import { addTripAlbum, checkAlbumLink, removeTripAlbum } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { ContextModalProps } from '@mantine/modals';
import type { FoundAlbum, TripAlbum } from '@src/types/photos.ts';
import type { Trip } from '@src/types/trips.ts';
import type { FormEvent } from 'react';

const host = (server = '') => server.replace(/^https?:\/\//, '');

const formatDays = ({ from, to }: FoundAlbum) => {
  if (!from || !to) return '';
  return from === to ? dayjs(from).format('ll') : `${dayjs(from).format('ll')} – ${dayjs(to).format('ll')}`;
};

const AlbumRow = ({ album, problem, onRemoved }: { album: TripAlbum; problem?: string; onRemoved: () => unknown }) => {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);

  const remove = async () => {
    setRemoving(true);
    try {
      await removeTripAlbum(album.id);
      await onRemoved();
    } catch (error) {
      setRemoving(false);
      showErrorNotification({
        error,
        title: t('photo_album', 'Photo album'),
        message: t('album_remove_failed', 'The album could not be removed'),
      });
    }
  };

  return (
    <Card withBorder padding="sm" radius="md" component="li">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {album.name}
          </Text>
          <Text size="xs" c="dimmed">
            {album.addedByName
              ? t('album_added_by', 'Added by {{name}} from {{server}}', {
                  name: album.addedByName,
                  server: host(album.server),
                })
              : host(album.server)}
          </Text>
          {problem && (
            <Text size="xs" c="red" mt={4}>
              {problem}
            </Text>
          )}
        </div>
        {!asking && (
          <Button
            size="compact-sm"
            variant="default"
            style={{ flex: 'none' }}
            onClick={() => setAsking(true)}
            aria-label={t('album_remove_named', 'Remove {{name}}', { name: album.name })}
          >
            {t('remove', 'Remove')}
          </Button>
        )}
      </Group>
      {asking && (
        <Group mt="xs" gap="xs">
          <Text size="sm" style={{ flex: '1 1 220px' }}>
            {t('album_remove_question', 'Nobody will see these photos on the trip any more. They stay in Immich.')}
          </Text>
          <Button size="compact-sm" variant="default" onClick={() => setAsking(false)} disabled={removing} autoFocus>
            {t('cancel', 'Cancel')}
          </Button>
          <Button size="compact-sm" color="red" onClick={remove} loading={removing}>
            {t('album_remove', 'Remove album')}
          </Button>
        </Group>
      )}
    </Card>
  );
};

/** The Immich albums of a trip, and a place to paste the link of another. */
export const PhotoAlbumsModal = ({ innerProps }: ContextModalProps<{ trip: Trip }>) => {
  const { trip } = innerProps;
  const { t, i18n } = useTranslation();
  const { data: albums, isPending } = useTripAlbums(trip.id);
  const { data: photos } = useTripPhotos(trip.id);
  const refreshAlbums = useRefreshAlbums();

  const [link, setLink] = useState('');
  const [found, setFound] = useState<FoundAlbum>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const problems = new Map((photos || []).map((album) => [album.id, albumProblem(album.state, album.name, t)]));
  const usable = found?.state === 'ok' ? found : undefined;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      const status = (failure as { status?: number }).status;
      setError(
        status === 429
          ? t('album_too_many_links', 'Too many links in a short time. Try again in an hour.')
          : status === 400
            ? t('album_too_many', 'This trip has as many albums as it can. Remove one first.')
            : t('album_add_failed', 'The album could not be added. Try again.')
      );
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const result = await checkAlbumLink(trip.id, link.trim());
      setFound(result);
      setError(linkProblem(result.state, host(result.server), t));
    });

  const add = () =>
    run(async () => {
      const result = await addTripAlbum(trip.id, link.trim());
      if (result.state !== 'ok') {
        setFound(undefined);
        setError(linkProblem(result.state, host(found?.server), t));
        return;
      }
      showSaveSuccessNotification({
        title: t('photo_album', 'Photo album'),
        message: t('album_added', 'The photos of "{{name}}" are now on the trip', { name: usable?.name }),
      });
      setLink('');
      setFound(undefined);
      await refreshAlbums(trip.id);
    });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (link.trim() && !busy) void (usable ? add() : check());
  };

  const people = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(usable?.people || []);

  return (
    <Stack gap="md">
      {isPending && <Loader type="dots" size="sm" />}
      {!!albums?.length && (
        <Stack
          gap="xs"
          component="ul"
          p={0}
          m={0}
          style={{ listStyle: 'none' }}
          aria-label={t('albums_on_trip', 'Albums on this trip')}
        >
          {albums.map((album) => (
            <AlbumRow
              key={album.id}
              album={album}
              problem={problems.get(album.id)}
              onRemoved={() => refreshAlbums(trip.id)}
            />
          ))}
        </Stack>
      )}

      <form onSubmit={onSubmit}>
        <Stack gap="sm">
          <TextInput
            label={t('album_link', 'Shared link of an Immich album')}
            description={t(
              'album_link_desc',
              'In Immich, open the album, choose Share, and create a link without a password.'
            )}
            placeholder="https://photos.example.com/share/…"
            value={link}
            onChange={(event) => {
              setLink(event.currentTarget.value);
              setFound(undefined);
              setError(undefined);
            }}
            error={error}
            inputMode="url"
            autoComplete="off"
            data-autofocus
          />

          {usable && (
            <Card withBorder padding="sm" radius="md" data-testid="album-preview" role="status">
              <Group gap="sm" wrap="nowrap" align="flex-start">
                <IconPhoto size={20} aria-hidden />
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                    {usable.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {[
                      t('album_photos', '{{count}} photos', { count: usable.count || 0 }),
                      formatDays(usable),
                      host(usable.server),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </div>
              </Group>
              <Text size="sm" mt="sm">
                {t(
                  'album_who_sees',
                  'Everyone who can open this trip will see these photos, and photos added to the album later. That is {{people}}, and any traveler on the trip with a Surmai account.',
                  { people }
                )}
              </Text>
              {usable.alreadyAdded && (
                <Text size="sm" mt="xs">
                  {t('album_already_added', 'This album is already on the trip. Adding it again replaces its link.')}
                </Text>
              )}
            </Card>
          )}

          <Group justify="flex-end">
            <Button type="submit" loading={busy} disabled={!link.trim()}>
              {usable ? t('album_add', 'Add to trip') : t('album_check', 'Look up album')}
            </Button>
          </Group>
        </Stack>
      </form>

      {!isPending && !albums && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {t('albums_failed', 'The albums of this trip could not be loaded.')}
        </Alert>
      )}
    </Stack>
  );
};
