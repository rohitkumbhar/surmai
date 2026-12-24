import { Button, Stack, Text } from '@mantine/core';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Marker, Polyline, Popup, useMap } from 'react-leaflet';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { buildStopIcon } from '@src/components/maps/markerIcons.ts';
import { popupPadding } from '@src/components/trip/activities/explorer/mapView.ts';
import { entryLink } from '@src/components/trip/map/tripMapData.ts';
import { kindLabel, roleLabel } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, markerIconFor } from '@src/components/trip/map/tripMarkerIcons.ts';
import { bend, isAtStop } from '@src/components/trip/map/tripStops.ts';
import { useOpenPopup } from '@src/components/trip/map/useOpenPopup.ts';
import { useZoom } from '@src/components/trip/map/useZoom.ts';
import { formatDateTime } from '@src/lib/time.ts';

import type { TripMapData, TripMapEntry } from '@src/components/trip/map/tripMapData.ts';
import type { TripStop } from '@src/components/trip/map/tripStops.ts';
import type { Marker as LeafletMarker } from 'leaflet';

/** From this zoom on the map shows a region rather than the trip, and every pin has room */
const CLOSE = 9;

const EntryTime = ({ entry }: { entry: TripMapEntry }) => {
  const { user } = useCurrentUser();
  if (!entry.startTime) {
    return null;
  }
  return (
    <Text size="xs" c="dimmed" component="div">
      {formatDateTime(entry.startTime, user)}
      {entry.endTime && entry.endTime !== entry.startTime ? ` – ${formatDateTime(entry.endTime, user)}` : ''}
    </Text>
  );
};

/** The trip's pins and journey lines, for use inside a MapContainer. */
export const TripEntryLayers = ({
  tripId,
  data,
  stops,
  picked,
}: {
  tripId: string;
  data: TripMapData;
  stops: TripStop[];
  /** The pin picked in the list beside the map */
  picked: { key: string } | null;
}) => {
  const { t } = useTranslation();
  const map = useMap();
  const close = useZoom() >= CLOSE;
  const pins = useRef(new Map<string, LeafletMarker>());
  useOpenPopup(pins, picked);

  return (
    <>
      {data.routes.map((route) => (
        <Polyline
          key={route.key}
          positions={route.kind === 'flight' ? bend(route.from, route.to) : [route.from, route.to]}
          className="surmai-map-route"
          pathOptions={{
            color: ENTRY_COLORS.transportation,
            weight: 3,
            opacity: 0.8,
            dashArray: route.kind === 'flight' ? '6 8' : undefined,
          }}
        />
      ))}

      {data.markers
        // From afar the destination's own pin stands for what is there
        .filter((marker) => close || !isAtStop(stops, marker))
        .map((marker) => (
          <Marker
            key={marker.key}
            position={marker.position}
            icon={markerIconFor(marker)}
            title={marker.name}
            // Above the things to do around it
            zIndexOffset={5000}
            ref={(pin) => {
              if (pin) {
                pins.current.set(marker.key, pin);
              } else {
                pins.current.delete(marker.key);
              }
            }}
          >
            <Popup {...popupPadding(map)}>
              <Stack gap={4} miw={200}>
                <Text size="xs" c="dimmed" tt="uppercase" fw={700} lts="0.06em" component="div">
                  {kindLabel(t, marker)}
                </Text>
                <Text fw={600} size="sm" component="div">
                  {marker.name}
                </Text>
                {marker.placeName && marker.placeName !== marker.name && (
                  <Text size="xs" component="div">
                    {roleLabel(t, marker.role) ? `${roleLabel(t, marker.role)}: ` : ''}
                    {marker.placeName}
                  </Text>
                )}
                <EntryTime entry={marker} />
                <Button
                  component={Link}
                  to={entryLink(tripId, marker)}
                  size="compact-xs"
                  variant="light"
                  mt={4}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {t('trip_map_open_entry', 'Open in trip')}
                </Button>
              </Stack>
            </Popup>
          </Marker>
        ))}
    </>
  );
};

/** The trip's destinations, numbered in their order. Each opens when it is picked. */
export const StopMarkers = ({
  stops,
  open,
  onOpen,
}: {
  stops: TripStop[];
  open?: TripStop;
  onOpen: (stop: TripStop) => void;
}) => {
  const close = useZoom() >= CLOSE;
  return stops
    .filter((stop) => stop.position && !(close && stop === open))
    .map((stop) => (
      <Marker
        key={stop.number}
        position={stop.position!}
        icon={buildStopIcon(stop.number, stop.destination.name)}
        title={stop.destination.name}
        zIndexOffset={8000}
        eventHandlers={{ click: () => onOpen(stop) }}
      />
    ));
};
