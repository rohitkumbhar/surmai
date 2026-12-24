import { Box, Button, Group, Modal, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconMap2, IconMapPin, IconSearch } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { MapContainer, ZoomControl } from 'react-leaflet';

import 'leaflet/dist/leaflet.css';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import classes from '@src/components/trip/activities/explorer/Explorer.module.css';
import { ExplorerView } from '@src/components/trip/activities/explorer/MapHelpers.tsx';
import { POIMarkers } from '@src/components/trip/activities/explorer/POIMarkers.tsx';
import { SearchPanel } from '@src/components/trip/activities/explorer/SearchPanel.tsx';
import { useExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import { TripEntryLayers } from '@src/components/trip/map/TripEntryLayers.tsx';
import { useTripMapData } from '@src/components/trip/map/useTripMapData.ts';

import type { Trip } from '@src/types/trips.ts';

const ExplorerContent = ({ trip, onSuccess }: { trip: Trip; onSuccess: () => void }) => {
  const { t } = useTranslation();
  const state = useExplorerState(trip, true, onSuccess);
  const { mapData } = useTripMapData(trip.id);

  if (!state.center) {
    return (
      <Stack h="100%" align="center" justify="center" gap="md" p="xl">
        <ThemeIcon size={64} radius="xl" variant="light" color="gray">
          <IconMapPin size={32} />
        </ThemeIcon>
        <Text fw={500} c="dimmed" ta="center">
          {t('explorer_no_coords', 'None of the trip destinations has coordinates to explore around.')}
        </Text>
      </Stack>
    );
  }

  return (
    <Box
      style={{ position: 'absolute', inset: 0 }}
      data-testid="explorer-map"
      data-explorer
      data-selected={state.selection ? true : undefined}
      className={classes.explorer}
    >
      {state.viewMoved && (
        <Button
          style={{
            position: 'absolute',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            boxShadow: '0 4px 14px rgba(0,0,0,0.15)',
          }}
          leftSection={<IconSearch size={16} />}
          onClick={state.searchThisArea}
          radius="xl"
          size="sm"
        >
          {t('explorer_search_this_area', 'Search this area')}
        </Button>
      )}
      <MapContainer
        center={state.center}
        zoom={13}
        style={{ height: '100%', width: '100%' }}
        scrollWheelZoom={true}
        zoomControl={false}
      >
        <SurmaiTileLayer />
        <ZoomControl position="bottomright" />
        <ExplorerView center={state.center} selection={state.selection} onMoved={state.onViewMoved} />
        <TripEntryLayers tripId={trip.id} data={mapData} />
        <POIMarkers
          places={state.places}
          addedIds={state.addedIds}
          savingId={state.savingId}
          selection={state.selection}
          onAdd={state.addPlace}
          onSelect={state.select}
          onDeselect={state.deselect}
        />
      </MapContainer>
      <SearchPanel state={state} />
    </Box>
  );
};

/** Browse a trip destination for things to do, and add them to the trip as draft activities. */
export const ActivityExplorerModal = ({
  opened,
  onClose,
  trip,
  onSuccess,
}: {
  opened: boolean;
  onClose: () => void;
  trip: Trip;
  onSuccess: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      fullScreen
      opened={opened}
      onClose={onClose}
      title={
        <Group gap="sm" wrap="nowrap">
          <div className={classes.titleIcon}>
            <IconMap2 size={18} />
          </div>
          <div>
            <Title order={2} fz="md" fw={700} lh={1.2}>
              {t('explorer_title', 'Explore things to do')}
            </Title>
            <Text fz={13} c="dimmed" lh={1.3}>
              {trip.name}
            </Text>
          </div>
        </Group>
      }
      padding={0}
      styles={{
        content: { height: '100%', display: 'flex', flexDirection: 'column' },
        body: { flex: 1, position: 'relative', overflow: 'hidden' },
      }}
      classNames={{ header: classes.header }}
    >
      {opened && <ExplorerContent trip={trip} onSuccess={onSuccess} />}
    </Modal>
  );
};
