import { Anchor, Badge, Box, Button, Card, Group, List, LoadingOverlay, Stack, Text, ThemeIcon, Title } from '@mantine/core';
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

  return (
    <Stack mt="sm" gap="sm">
      {canExplore && (
        <>
          <ActivityExplorerModal trip={trip} opened={explorerOpened} onClose={closeExplorer} onSuccess={() => {}} />
          <Group justify="flex-end">
            <Button variant="light" leftSection={<IconMap2 size={18} stroke={1.5} />} onClick={openExplorer}>
              {t('activity_explore', 'Explore things to do')}
            </Button>
          </Group>
        </>
      )}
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

            <TripEntryLayers tripId={tripId} data={mapData} showLinks />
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
