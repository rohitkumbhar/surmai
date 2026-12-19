import { Anchor, Badge, Box, Card, Group, List, LoadingOverlay, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconMapPinOff } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import { Link } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import {
  boundsOf,
  buildTripMapData,
  destinationPositions,
  entryLink,
} from '@src/components/trip/map/tripMapData.ts';
import { kindLabel, missingLabel, roleLabel } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, iconForEntry, markerIconFor } from '@src/components/trip/map/tripMarkerIcons.ts';
import { listActivities, listLodgings, listTransportations } from '@src/lib/api';
import { formatDateTime } from '@src/lib/time.ts';

import type { LatLng, TripMapEntry } from '@src/components/trip/map/tripMapData.ts';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips.ts';

/** Frames the map around the points, again whenever they change. */
const FitToPoints = ({ points }: { points: LatLng[] }) => {
  const map = useMap();
  const bounds = useMemo(() => boundsOf(points), [points]);
  useEffect(() => {
    if (!bounds) {
      return;
    }
    if (bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]) {
      map.setView(bounds[0], 13);
    } else {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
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

export const TripMap = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const tripId = trip.id;

  // The same queries as the Organization tab, so each tab reuses what the other loaded
  const { data: transportations, isPending: transportationsPending } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId),
  });
  const { data: lodgings, isPending: lodgingsPending } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', tripId],
    queryFn: () => listLodgings(tripId),
  });
  const { data: activities, isPending: activitiesPending } = useQuery<Activity[]>({
    queryKey: ['listActivities', tripId],
    queryFn: () => listActivities(tripId),
  });

  const mapData = useMemo(
    () => buildTripMapData({ transportations, lodgings, activities }),
    [transportations, lodgings, activities]
  );

  const points = useMemo(() => {
    const entryPoints = mapData.markers.map((marker) => marker.position);
    return entryPoints.length > 0 ? entryPoints : destinationPositions(trip.destinations);
  }, [mapData, trip.destinations]);

  const loading = transportationsPending || lodgingsPending || activitiesPending;
  const initialBounds = boundsOf(points);

  return (
    <Stack mt="sm" gap="sm">
      <Card withBorder p={0} pos="relative" style={{ overflow: 'hidden' }}>
        <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />
        <Box h={{ base: '60vh', md: '65vh' }} mih={320} data-testid="trip-map">
          <MapContainer
            center={initialBounds ? initialBounds[0] : [20, 0]}
            zoom={initialBounds ? 10 : 2}
            scrollWheelZoom={true}
            style={{ height: '100%', width: '100%' }}
          >
            <SurmaiTileLayer />
            <FitToPoints points={points} />

            {mapData.routes.map((route) => (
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

            {mapData.markers.map((marker) => (
              <Marker key={marker.key} position={marker.position} icon={markerIconFor(marker)} title={marker.name}>
                <Popup>
                  <Stack gap={4} miw={200}>
                    <Text size="xs" c="dimmed" tt="uppercase" fw={700} component="div">
                      {kindLabel(t, marker)}
                    </Text>
                    <Text fw={700} size="sm" component="div">
                      {marker.name}
                    </Text>
                    {marker.placeName && marker.placeName !== marker.name && (
                      <Text size="xs" component="div">
                        {roleLabel(t, marker.role) ? `${roleLabel(t, marker.role)}: ` : ''}
                        {marker.placeName}
                      </Text>
                    )}
                    <EntryTime entry={marker} />
                    <Anchor component={Link} to={entryLink(tripId, marker)} size="xs">
                      {t('trip_map_open_entry', 'Open in trip')}
                    </Anchor>
                  </Stack>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        </Box>
      </Card>

      <Group gap="xs">
        {(['transportation', 'lodging', 'activity'] as const).map((type) => (
          <Badge key={type} variant="dot" color={ENTRY_COLORS[type]} size="lg">
            {type === 'transportation'
              ? t('transportation_section_name', 'Transportation')
              : type === 'lodging'
                ? t('lodging_section_name', 'Lodging')
                : t('activities', 'Activities')}
          </Badge>
        ))}
      </Group>

      {!loading && mapData.unplaced.length > 0 && (
        <Card withBorder data-testid="trip-map-unplaced">
          <Group gap="xs" mb="xs">
            <ThemeIcon variant="light" color="gray" size="sm">
              <IconMapPinOff size={14} />
            </ThemeIcon>
            <Title order={6}>{t('trip_map_not_on_map', 'Not on the map')}</Title>
          </Group>
          <Text size="xs" c="dimmed" mb="sm">
            {t(
              'trip_map_not_on_map_desc',
              'These entries have no place with coordinates. Pick a place, airport or destination when editing them to show them here.'
            )}
          </Text>
          <List spacing="xs" size="sm" listStyleType="none">
            {mapData.unplaced.map((entry) => {
              const EntryIcon = iconForEntry(entry);
              return (
                <List.Item
                  key={`${entry.id}-${entry.missing}`}
                  icon={
                    <ThemeIcon variant="light" size="sm" color={ENTRY_COLORS[entry.entryType]}>
                      <EntryIcon size={14} />
                    </ThemeIcon>
                  }
                >
                  <Group gap="xs" wrap="wrap">
                    <Anchor component={Link} to={entryLink(tripId, entry)} size="sm">
                      {entry.name}
                    </Anchor>
                    <Text size="xs" c="dimmed">
                      {kindLabel(t, entry)} · {missingLabel(t, entry)}
                    </Text>
                  </Group>
                </List.Item>
              );
            })}
          </List>
        </Card>
      )}

      {!loading && mapData.markers.length === 0 && mapData.unplaced.length === 0 && (
        <Text size="sm" c="dimmed">
          {t('trip_map_empty', 'Add transportation, lodging or activities to see them on the map.')}
        </Text>
      )}
    </Stack>
  );
};
