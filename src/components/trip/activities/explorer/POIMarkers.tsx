import { Anchor, Button, Stack, Text } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Marker, Popup, useMap } from 'react-leaflet';

import { categoryInfo, placeMarkerIcon } from '@src/components/trip/activities/explorer/categories.ts';
import { humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { crowdedOut, popupPadding } from '@src/components/trip/activities/explorer/mapView.ts';
import { useOpenPopup } from '@src/components/trip/map/useOpenPopup.ts';
import { useZoom } from '@src/components/trip/map/useZoom.ts';

import type { Selection } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import type { ExplorePlace } from '@src/lib/api';
import type { Marker as LeafletMarker } from 'leaflet';

export const POIMarkers = ({
  places,
  addedIds,
  savingId,
  selection,
  onAdd,
  onSelect,
  onDeselect,
}: {
  places: ExplorePlace[];
  addedIds: Set<string>;
  savingId: string | null;
  selection: Selection | null;
  onAdd: (place: ExplorePlace) => void;
  onSelect: (place: ExplorePlace, from: Selection['from']) => void;
  onDeselect: (id: string) => void;
}) => {
  const { t } = useTranslation();
  const map = useMap();
  const markers = useRef(new Map<string, LeafletMarker>());

  // One picked on the map is open already
  const picked = useMemo(() => (selection?.from === 'list' ? { key: selection.place.id } : null), [selection]);
  useOpenPopup(markers, picked);

  const zoom = useZoom();
  const minor = crowdedOut(
    places.map(({ id, fame, latitude, longitude }) => ({
      id,
      fame,
      position: map.project([latitude, longitude], zoom),
    }))
  );

  return (
    <>
      {places.map((place) => {
        const isAdded = addedIds.has(place.id);
        const isSelected = selection?.place.id === place.id;
        const info = categoryInfo(place.category);
        return (
          <Marker
            key={place.id}
            position={[place.latitude, place.longitude]}
            icon={placeMarkerIcon(place, isAdded, isSelected ? 'selected' : minor.has(place.id) ? 'minor' : 'normal')}
            title={place.name}
            zIndexOffset={isSelected ? 10_000 : minor.has(place.id) ? -5000 : 0}
            ref={(marker) => {
              if (marker) {
                markers.current.set(place.id, marker);
              } else {
                markers.current.delete(place.id);
              }
            }}
            eventHandlers={{
              popupopen: () => onSelect(place, 'map'),
              popupclose: () => onDeselect(place.id),
            }}
          >
            <Popup {...popupPadding(map)}>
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
