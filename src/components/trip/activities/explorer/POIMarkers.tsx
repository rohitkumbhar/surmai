import { Anchor, Button, Stack, Text } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Marker, Popup, useMap } from 'react-leaflet';

import { categoryInfo, placeMarkerIcon } from '@src/components/trip/activities/explorer/categories.ts';
import { humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { freeArea } from '@src/components/trip/activities/explorer/mapView.ts';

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

  // The map is still on its way to a place picked in the list. Its details open
  // when it has arrived.
  useEffect(() => {
    if (selection?.from !== 'list') {
      return;
    }
    const open = () => markers.current.get(selection.place.id)?.openPopup();
    // Not the one that is open already, since closing it would unpick the place
    if (!markers.current.get(selection.place.id)?.isPopupOpen()) {
      map.closePopup();
    }
    map.once('moveend', open);
    const timer = setTimeout(open, 1000);
    return () => {
      map.off('moveend', open);
      clearTimeout(timer);
    };
  }, [selection, map]);

  // Popups stay clear of the search panel
  const free = freeArea(map);
  const size = map.getSize();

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
            icon={placeMarkerIcon(place, isAdded, isSelected)}
            title={place.name}
            zIndexOffset={isSelected ? 10_000 : 0}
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
            <Popup
              autoPanPaddingTopLeft={[free.left + 10, 10]}
              autoPanPaddingBottomRight={[10, size.y - free.bottom + 10]}
            >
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
