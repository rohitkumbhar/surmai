import { Button, Stack, Text } from '@mantine/core';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Marker, Polyline, Popup, useMap } from 'react-leaflet';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { boundsOf, entryLink } from '@src/components/trip/map/tripMapData.ts';
import { kindLabel, roleLabel } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, markerIconFor } from '@src/components/trip/map/tripMarkerIcons.ts';
import { formatDateTime } from '@src/lib/time.ts';

import type { LatLng, TripMapData, TripMapEntry } from '@src/components/trip/map/tripMapData.ts';

/**
 * Frames the map around the points, again whenever they change. Without
 * animation: Leaflet ignores a new view asked for while it is still animating
 * to the last one, and the entries arrive in three queries, one after another.
 */
export const FitToPoints = ({ points }: { points: LatLng[] }) => {
  const map = useMap();
  const bounds = useMemo(() => boundsOf(points), [points]);
  useEffect(() => {
    if (!bounds) {
      return;
    }
    if (bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]) {
      map.setView(bounds[0], 13, { animate: false });
    } else {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14, animate: false });
    }
  }, [bounds, map]);
  return null;
};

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
  showLinks = false,
}: {
  tripId: string;
  data: TripMapData;
  showLinks?: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <>
    {data.routes.map((route) => (
      <Polyline
        key={route.key}
        positions={[route.from, route.to]}
        className="surmai-map-route"
        pathOptions={{
          color: ENTRY_COLORS.transportation,
          weight: 3,
          opacity: 0.8,
          dashArray: route.kind === 'flight' ? '6 8' : undefined,
        }}
      />
    ))}

    {data.markers.map((marker) => (
      <Marker key={marker.key} position={marker.position} icon={markerIconFor(marker)} title={marker.name}>
        <Popup>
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
            {showLinks && (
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
            )}
          </Stack>
        </Popup>
      </Marker>
    ))}
    </>
  );
};
