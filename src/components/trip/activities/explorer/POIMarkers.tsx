import { Anchor, Button, Stack, Text } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Marker, Popup } from 'react-leaflet';

import { categoryInfo, placeMarkerIcon } from '@src/components/trip/activities/explorer/categories.ts';
import { humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';

import type { ExplorePlace } from '@src/lib/api';

export const POIMarkers = ({
  places,
  addedIds,
  savingId,
  onAdd,
}: {
  places: ExplorePlace[];
  addedIds: Set<string>;
  savingId: string | null;
  onAdd: (place: ExplorePlace) => void;
}) => {
  const { t } = useTranslation();

  return (
    <>
      {places.map((place) => {
        const isAdded = addedIds.has(place.id);
        const info = categoryInfo(place.category);
        return (
          <Marker
            key={place.id}
            position={[place.latitude, place.longitude]}
            icon={placeMarkerIcon(place, isAdded)}
            title={place.name}
          >
            <Popup>
              <Stack gap={6} miw={220}>
                <div>
                  <Text fw={700} size="sm" component="div">
                    {place.name}
                  </Text>
                  {place.nameEn && (
                    <Text size="xs" component="div">
                      {place.nameEn}
                    </Text>
                  )}
                  <Text size="xs" c="dimmed" component="div">
                    {humanizeKind(place.kind) || t(info.labelKey, info.label)}
                  </Text>
                </div>
                {place.address && (
                  <Text size="xs" component="div">
                    {place.address}
                  </Text>
                )}
                {place.openingHours && (
                  <Text size="xs" c="dimmed" component="div">
                    {place.openingHours}
                  </Text>
                )}
                {place.website && (
                  <Anchor size="xs" href={place.website} target="_blank" rel="noopener noreferrer">
                    {t('explorer_visit_website', 'Website')}
                  </Anchor>
                )}
                <Button
                  size="compact-sm"
                  leftSection={isAdded ? <IconCheck size={14} /> : <IconPlus size={14} />}
                  onClick={() => !isAdded && onAdd(place)}
                  disabled={isAdded}
                  loading={savingId === place.id}
                  color={isAdded ? 'teal' : undefined}
                  variant={isAdded ? 'light' : 'filled'}
                >
                  {isAdded ? t('explorer_added', 'Added to the trip') : t('explorer_add_to_trip', 'Add to trip')}
                </Button>
              </Stack>
            </Popup>
          </Marker>
        );
      })}
    </>
  );
};
