import { Alert, Button, Card, Group, Skeleton, Stack, Switch, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy, IconShieldLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { DEFAULT_TILE_ATTRIBUTION, DEFAULT_TILE_URL, isValidTileUrl } from '@src/components/maps/tiles.ts';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { MapTilesSettings } from '@src/types/settings.ts';

const tilesKey = 'map_tiles';
const explorerKey = 'places_explorer';

export const DEFAULT_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

type PlacesExplorerSettings = { enabled: boolean; overpassUrl: string };

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !!url.host;
  } catch {
    return false;
  }
};

/** Where every map loads its tiles from. The tile server sees which areas people look at. */
const MapTilesSettingsCard = () => {
  const { t } = useTranslation();
  const { data: tiles, refetch } = useQuery({
    queryKey: ['getSettingsForKey', tilesKey],
    queryFn: async () => (await getSettingsForKey<MapTilesSettings>(tilesKey)) || null,
  });

  const form = useForm<MapTilesSettings>({
    mode: 'uncontrolled',
    initialValues: { url: DEFAULT_TILE_URL, attribution: DEFAULT_TILE_ATTRIBUTION },
    validate: {
      url: (value) =>
        isValidTileUrl(value.trim())
          ? null
          : t('map_tiles_url_invalid', 'Use an http(s) address with {z}, {x} and {y} in it'),
      attribution: (value) =>
        value.length > 500 ? t('map_tiles_attribution_too_long', 'Keep it under 500 characters') : null,
    },
  });

  useEffect(() => {
    if (tiles) {
      form.setValues({ url: tiles.url || DEFAULT_TILE_URL, attribution: tiles.attribution ?? '' });
      form.resetDirty();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tiles]);

  const save = (values: MapTilesSettings) =>
    setSettingsForKey(tilesKey, { url: values.url.trim(), attribution: values.attribution.trim() })
      .then(() => {
        showSaveSuccessNotification({
          title: t('map_settings', 'Maps'),
          message: t('map_settings_saved', 'Saved. Maps use the new tiles the next time Surmai is opened.'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('map_settings_failed', 'Could not save the map settings'),
          error,
        });
      });

  if (tiles === undefined) {
    return <Skeleton h={200} />;
  }

  return (
    <Card w={'100%'} data-testid="map-settings">
      <form onSubmit={form.onSubmit(save)}>
        <Title order={5} fw={500}>
          {t('map_settings', 'Maps')}
        </Title>
        <Text size="sm" c="dimmed" mb="sm">
          {t(
            'map_tiles_desc',
            'Map images come from this tile server, which can see roughly where your users are looking. The default is OpenStreetMap; point it at a tile server you run or trust.'
          )}
        </Text>
        {tiles === null && (
          <Alert
            color="orange"
            variant="light"
            mb="sm"
            icon={<IconShieldLock size={18} />}
            title={t('map_tiles_not_chosen', 'No tile server chosen yet')}
          >
            {t(
              'map_tiles_not_chosen_desc',
              'Maps load their pictures from {{host}} until you choose. Save to keep it on purpose, or enter a server you run or trust.',
              { host: 'tile.openstreetmap.org' }
            )}
          </Alert>
        )}
        <TextInput
          label={t('map_tiles_url', 'Tile URL template')}
          description={t('map_tiles_url_desc', 'For example https://tile.openstreetmap.org/{z}/{x}/{y}.png')}
          required
          key={form.key('url')}
          {...form.getInputProps('url')}
        />
        <Textarea
          mt="sm"
          label={t('map_tiles_attribution', 'Attribution')}
          description={t('map_tiles_attribution_desc', 'Credit shown on every map, as the tile provider requires. Links are allowed.')}
          autosize
          minRows={2}
          key={form.key('attribution')}
          {...form.getInputProps('attribution')}
        />
        <Group mt="md" justify="flex-end">
          <Button
            variant="subtle"
            onClick={() => form.setValues({ url: DEFAULT_TILE_URL, attribution: DEFAULT_TILE_ATTRIBUTION })}
          >
            {t('map_tiles_use_default', 'Use OpenStreetMap')}
          </Button>
          <Button type="submit" leftSection={<IconDeviceFloppy size={14} />}>
            {t('save', 'Save')}
          </Button>
        </Group>
      </form>
    </Card>
  );
};

/** The Overpass endpoint the destination explorer asks. Off until an administrator turns it on. */
const PlacesExplorerSettingsCard = () => {
  const { t } = useTranslation();
  const { data: explorer, refetch } = useQuery({
    queryKey: ['getSettingsForKey', explorerKey],
    queryFn: async () => (await getSettingsForKey<PlacesExplorerSettings>(explorerKey)) || null,
  });

  const form = useForm<PlacesExplorerSettings>({
    mode: 'uncontrolled',
    initialValues: { enabled: false, overpassUrl: DEFAULT_OVERPASS_URL },
    validate: {
      overpassUrl: (value) =>
        isHttpUrl(value.trim()) ? null : t('places_explorer_url_invalid', 'Use an http(s) address'),
    },
  });

  useEffect(() => {
    if (explorer) {
      form.setValues({ enabled: !!explorer.enabled, overpassUrl: explorer.overpassUrl || DEFAULT_OVERPASS_URL });
      form.resetDirty();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explorer]);

  const save = (values: PlacesExplorerSettings) =>
    setSettingsForKey(explorerKey, { enabled: values.enabled, overpassUrl: values.overpassUrl.trim() })
      .then(() => {
        showSaveSuccessNotification({
          title: t('places_explorer', 'Destination explorer'),
          message: t('places_explorer_saved', 'Saved. Users see the change the next time Surmai is opened.'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('places_explorer_failed', 'Could not save the explorer settings'),
          error,
        });
      });

  if (explorer === undefined) {
    return <Skeleton h={160} />;
  }

  return (
    <Card w={'100%'} data-testid="places-explorer-settings">
      <form onSubmit={form.onSubmit(save)}>
        <Group justify="space-between" align="flex-start">
          <div>
            <Title order={5} fw={500}>
              {t('places_explorer', 'Destination explorer')}
            </Title>
            <Text size="sm" c="dimmed">
              {t(
                'places_explorer_desc',
                'Lets users browse a destination for things to do and add them to a trip. Places come from OpenStreetMap through an Overpass server.'
              )}
            </Text>
          </div>
          <Switch
            size="lg"
            onLabel="ON"
            offLabel="OFF"
            aria-label={t('places_explorer_enable', 'Enable the destination explorer')}
            key={form.key('enabled')}
            {...form.getInputProps('enabled', { type: 'checkbox' })}
          />
        </Group>
        <Alert mt="sm" variant="light" color="yellow" icon={<IconShieldLock />}>
          {t(
            'places_explorer_privacy',
            'The Overpass server is sent the area around each destination users explore, from this server rather than their browsers. The default is the public overpass-api.de; run your own Overpass instance to keep this on your network.'
          )}
        </Alert>
        <TextInput
          mt="sm"
          label={t('places_explorer_url', 'Overpass API endpoint')}
          description={t('places_explorer_url_desc', 'The interpreter URL, for example https://overpass-api.de/api/interpreter')}
          required
          key={form.key('overpassUrl')}
          {...form.getInputProps('overpassUrl')}
        />
        <Group mt="md" justify="flex-end">
          <Button type="submit" leftSection={<IconDeviceFloppy size={14} />}>
            {t('save', 'Save')}
          </Button>
        </Group>
      </form>
    </Card>
  );
};

export const MapSettings = () => (
  <Stack>
    <MapTilesSettingsCard />
    <PlacesExplorerSettingsCard />
  </Stack>
);
