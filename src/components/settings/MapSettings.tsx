import { Button, Card, Group, Skeleton, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { DEFAULT_TILE_ATTRIBUTION, DEFAULT_TILE_URL, isValidTileUrl } from '@src/components/maps/tiles.ts';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { MapTilesSettings } from '@src/types/settings.ts';

const tilesKey = 'map_tiles';

/** Where every map loads its tiles from. The tile server sees which areas people look at. */
export const MapSettings = () => {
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
