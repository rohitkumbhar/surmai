import { ActionIcon, Button, LoadingOverlay, Modal, Tooltip } from '@mantine/core';
import { IconCurrentLocation, IconMaximize, IconMinimize, IconSearch } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, ZoomControl } from 'react-leaflet';
import { useNavigate, useSearchParams } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import { lodgingFromPlace } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { POIMarkers } from '@src/components/trip/activities/explorer/POIMarkers.tsx';
import { useExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import { GenericLodgingForm } from '@src/components/trip/lodging/GenericLodgingForm.tsx';
import { MyLocationMarker } from '@src/components/trip/map/MyLocationMarker.tsx';
import { StopMarkers, TripEntryLayers } from '@src/components/trip/map/TripEntryLayers.tsx';
import classes from '@src/components/trip/map/TripMap.module.css';
import { TripMapCamera } from '@src/components/trip/map/TripMapCamera.tsx';
import { TripMapPanel } from '@src/components/trip/map/TripMapPanel.tsx';
import { buildRoute, buildTripStops } from '@src/components/trip/map/tripStops.ts';
import { useMyLocation } from '@src/components/trip/map/useMyLocation.ts';
import { useTripMapData } from '@src/components/trip/map/useTripMapData.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';

import type { LatLng } from '@src/components/trip/map/tripMapData.ts';
import type { TripStop } from '@src/components/trip/map/tripStops.ts';
import type { LocationProblem } from '@src/components/trip/map/useMyLocation.ts';
import type { TravellerProfile, Trip } from '@src/types/trips.ts';

const WHOLE_TRIP = 'all';

const newLodging = (...from: Parameters<typeof lodgingFromPlace>) => {
  const lodging = lodgingFromPlace(...from);
  return { lodging, type: lodging.type };
};

/**
 * The trip on a map. As a whole it shows the route and the destinations. One
 * destination shows what is planned there and, where the explorer is on, things
 * to do around it that can be added to the trip.
 */
export const TripMap = ({ trip, tripTravellers }: { trip: Trip; tripTravellers?: TravellerProfile[] }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { mapData, loading } = useTripMapData(trip.id);
  const { placesExplorerEnabled, offline, isMobile } = useSurmaiContext();
  const canExplore = !!placesExplorerEnabled && !!trip.canUpdate && !offline;

  const stops = useMemo(() => buildTripStops(trip.destinations, mapData.markers), [trip.destinations, mapData]);
  const route = useMemo(() => buildRoute(stops, mapData.markers), [stops, mapData]);

  // What is open is part of the address, so that links lead to it and it survives a reload
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = params.get('stop');
  const placed = stops.filter((stop) => stop.position);
  // A trip to one place without a way there is all in that place
  const only = !wanted && !loading && placed.length === 1 && mapData.routes.length === 0 ? placed[0] : undefined;
  const open = placed.find((stop) => String(stop.number) === wanted) || only;

  const explorer = useExplorerState(trip, (canExplore && open?.destination) || null, open?.stay?.from);

  // Picked in the list, which the map then goes to
  const [pickedEntry, setPickedEntry] = useState<{ key: string; position: LatLng } | null>(null);
  const { selection } = explorer;
  const pickedPlace = useMemo(
    () =>
      selection?.from === 'list' ? { position: [selection.place.latitude, selection.place.longitude] as LatLng } : null,
    [selection]
  );

  const whyNoLocation = (problem: LocationProblem) =>
    showErrorNotification({
      title: t('trip_map_location_failed', 'Your location is not available'),
      message: {
        insecure: t('trip_map_location_insecure', 'Browsers only share it with sites opened over HTTPS.'),
        denied: t('trip_map_location_denied', 'Allow this site to use your location in the settings of your browser.'),
        unavailable: t('trip_map_location_unavailable', 'The device could not find out where it is. Try again later.'),
      }[problem],
      error: problem,
    });
  const me = useMyLocation(whyNoLocation);

  const openStop = (stop?: TripStop) => {
    setPickedEntry(null);
    navigate({ search: `?stop=${stop ? stop.number : WHOLE_TRIP}`, hash: 'map' }, { replace: true });
  };

  const points = useMemo(
    () => [
      ...mapData.markers.map((marker) => marker.position),
      ...stops.flatMap((stop) => (stop.position ? [stop.position] : [])),
    ],
    [mapData, stops]
  );

  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    if (!fullScreen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setFullScreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullScreen]);

  // On a phone the map takes up the screen below the tabs
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isMobile) {
      frame.current?.scrollIntoView({ block: 'end' });
    }
  }, [isMobile]);

  const fullScreenLabel = fullScreen
    ? t('trip_map_leave_full_screen', 'Leave full screen')
    : t('trip_map_full_screen', 'Full screen');

  const locateLabel = t('trip_map_my_location', 'Show where I am');

  return (
    <div
      ref={frame}
      className={classes.frame}
      data-testid="trip-map"
      data-explorer
      data-full-screen={fullScreen || undefined}
      data-selected={selection ? true : undefined}
    >
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ blur: 2 }} />

      <Modal
        opened={!!explorer.newStay}
        fullScreen={isMobile}
        size="xl"
        title={t('add_lodging', 'Add Lodging')}
        onClose={explorer.closeNewStay}
      >
        {explorer.newStay && open && (
          <GenericLodgingForm
            trip={trip}
            {...newLodging(explorer.newStay, trip, open.destination)}
            tripTravellers={tripTravellers}
            onSuccess={() => {
              void queryClient.invalidateQueries({ queryKey: ['listLodgings', trip.id] });
              explorer.closeNewStay();
            }}
            onCancel={explorer.closeNewStay}
          />
        )}
      </Modal>

      {canExplore && open && explorer.viewMoved && (
        <div className={classes.searchHere}>
          <Button leftSection={<IconSearch size={16} />} onClick={explorer.searchThisArea} radius="xl" size="sm">
            {t('explorer_search_this_area', 'Search this area')}
          </Button>
        </div>
      )}

      <MapContainer
        center={points[0] || [20, 0]}
        zoom={points.length > 0 ? 10 : 2}
        scrollWheelZoom={true}
        zoomControl={false}
        style={{ height: '100%', width: '100%' }}
      >
        <SurmaiTileLayer />
        <ZoomControl position="bottomright" />
        <TripMapCamera
          center={open?.position}
          points={points}
          target={pickedPlace || pickedEntry}
          here={me.target}
          searched={explorer.area}
          onMoved={explorer.onViewMoved}
        />
        <TripEntryLayers tripId={trip.id} data={mapData} stops={stops} picked={pickedEntry} />
        {me.location && <MyLocationMarker location={me.location} />}
        <StopMarkers stops={stops} open={open} onOpen={openStop} />
        <POIMarkers
          // What is in the trip has its own pin there
          places={explorer.places.filter((place) => !explorer.plannedAs.has(place.id))}
          addedIds={explorer.addedIds}
          savingId={explorer.savingId}
          selection={selection}
          onAdd={explorer.addPlace}
          onSelect={(place, from) => {
            setPickedEntry(null);
            explorer.select(place, from);
          }}
          onDeselect={explorer.deselect}
        />
      </MapContainer>

      <TripMapPanel
        tripId={trip.id}
        stops={stops}
        route={route}
        unplaced={mapData.unplaced}
        empty={!loading && mapData.markers.length === 0 && mapData.unplaced.length === 0}
        open={open}
        explorer={canExplore ? explorer : undefined}
        pickedEntry={pickedEntry?.key}
        onOpen={openStop}
        onPickEntry={({ key }) => {
          const marker = mapData.markers.find((m) => m.key === key);
          if (marker) {
            explorer.unselect();
            setPickedEntry({ key, position: marker.position });
          }
        }}
      />

      <Tooltip label={locateLabel} position="left" disabled={isMobile}>
        <ActionIcon
          className={classes.locate}
          size={isMobile ? 40 : 34}
          variant="default"
          aria-label={locateLabel}
          loading={me.waiting}
          data-active={!!me.location || undefined}
          onClick={me.locate}
        >
          <IconCurrentLocation size={isMobile ? 22 : 18} />
        </ActionIcon>
      </Tooltip>

      {!isMobile && (
        <Tooltip label={fullScreenLabel} position="left">
          <ActionIcon
            className={classes.fullScreen}
            size={34}
            variant="default"
            aria-label={fullScreenLabel}
            aria-pressed={fullScreen}
            onClick={() => setFullScreen(!fullScreen)}
          >
            {fullScreen ? <IconMinimize size={18} /> : <IconMaximize size={18} />}
          </ActionIcon>
        </Tooltip>
      )}
    </div>
  );
};
