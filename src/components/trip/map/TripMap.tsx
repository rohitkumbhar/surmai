import { Anchor, Box, Button, Card, Group, LoadingOverlay, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconMap2, IconMapPinOff } from '@tabler/icons-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer } from 'react-leaflet';
import { Link } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import { ActivityExplorerModal } from '@src/components/trip/activities/ActivityExplorerModal.tsx';
import { FitToPoints, TripEntryLayers } from '@src/components/trip/map/TripEntryLayers.tsx';
import classes from '@src/components/trip/map/TripMap.module.css';
import { boundsOf, destinationPositions, entryLink } from '@src/components/trip/map/tripMapData.ts';
import { kindLabel, missingLabel } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, iconForEntry } from '@src/components/trip/map/tripMarkerIcons.ts';
import { useTripMapData } from '@src/components/trip/map/useTripMapData.ts';

import type { Trip } from '@src/types/trips.ts';

export const TripMap = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const tripId = trip.id;

  const { mapData, loading } = useTripMapData(tripId);
  const { placesExplorerEnabled, offline } = useSurmaiContext();
  const canExplore = placesExplorerEnabled && trip.canUpdate && !offline;
  const [explorerOpened, { open: openExplorer, close: closeExplorer }] = useDisclosure(false);

  const points = useMemo(() => {
    const entryPoints = mapData.markers.map((marker) => marker.position);
    return entryPoints.length > 0 ? entryPoints : destinationPositions(trip.destinations);
  }, [mapData, trip.destinations]);

  const initialBounds = boundsOf(points);

  const legend = (['transportation', 'lodging', 'activity'] as const).map((type) => (
    <span key={type} className={classes.chip}>
      <span className={classes.dot} style={{ background: ENTRY_COLORS[type] }} />
      {type === 'transportation'
        ? t('transportation_section_name', 'Transportation')
        : type === 'lodging'
          ? t('lodging_section_name', 'Lodging')
          : t('activities', 'Activities')}
    </span>
  ));

  return (
    <Stack mt="sm" gap="sm">
      {canExplore && (
        <ActivityExplorerModal trip={trip} opened={explorerOpened} onClose={closeExplorer} onSuccess={() => {}} />
      )}
      <div className={classes.bar}>
        <div className={classes.legend}>{legend}</div>
        {canExplore && (
          <Button variant="light" leftSection={<IconMap2 size={16} />} onClick={openExplorer}>
            {t('activity_explore', 'Explore things to do')}
          </Button>
        )}
      </div>
      <Card withBorder p={0} className={classes.frame}>
        <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ blur: 2 }} />
        <Box className={classes.map} data-testid="trip-map">
          <MapContainer
            center={initialBounds ? initialBounds[0] : [20, 0]}
            zoom={initialBounds ? 10 : 2}
            scrollWheelZoom={true}
            style={{ height: '100%', width: '100%' }}
          >
            <SurmaiTileLayer />
            <FitToPoints points={points} />

            <TripEntryLayers tripId={tripId} data={mapData} showLinks />
          </MapContainer>
        </Box>
      </Card>

      {!loading && mapData.unplaced.length > 0 && (
        <Card withBorder data-testid="trip-map-unplaced">
          <Group gap={6} mb={2}>
            <IconMapPinOff size={14} color="var(--mantine-color-dimmed)" />
            <Title order={3} className={classes.cardTitle}>
              {t('trip_map_not_on_map', 'Not on the map')}
            </Title>
          </Group>
          <Text size="xs" c="dimmed" mb="xs">
            {t(
              'trip_map_not_on_map_desc',
              'These entries have no place with coordinates. Pick a place, airport or destination when editing them to show them here.'
            )}
          </Text>
          <div role="list">
            {mapData.unplaced.map((entry) => {
              const EntryIcon = iconForEntry(entry);
              const color = ENTRY_COLORS[entry.entryType];
              return (
                <div role="listitem" key={`${entry.id}-${entry.missing}`} className={classes.row}>
                  <div
                    className={classes.icon}
                    style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}
                  >
                    <EntryIcon size={17} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <Anchor component={Link} to={entryLink(tripId, entry)} size="sm" fw={600} c="var(--mantine-color-text)">
                      {entry.name}
                    </Anchor>
                    <Text size="xs" c="dimmed">
                      {kindLabel(t, entry)} · {missingLabel(t, entry)}
                    </Text>
                  </div>
                </div>
              );
            })}
          </div>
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
