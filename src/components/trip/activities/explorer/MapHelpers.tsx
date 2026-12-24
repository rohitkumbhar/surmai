import { useCallback, useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';

import { areaForView } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { centerFor, freeArea } from '@src/components/trip/activities/explorer/mapView.ts';

import type { Selection } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import type { ExploreArea } from '@src/lib/api';

/**
 * Moves the map to a destination when it changes and to a place picked in the
 * list, and reports the area the user moves the map to, so they can search it.
 * Moves the map makes itself are not reported.
 */
export const ExplorerView = ({
  center,
  selection,
  onMoved,
}: {
  center: [number, number] | null;
  selection: Selection | null;
  onMoved: (area: ExploreArea) => void;
}) => {
  const map = useMap();
  // Until when moves are the map's own, after it was moved to a destination or place
  const ownMoveUntil = useRef(0);
  const touched = useRef(false);
  const ownMove = () => {
    ownMoveUntil.current = Date.now() + 1500;
  };

  const report = () => {
    if (Date.now() < ownMoveUntil.current) {
      return;
    }
    touched.current = true;
    // What people see, and not what lies under the panel
    const free = freeArea(map);
    const middle = map.containerPointToLatLng([(free.left + free.right) / 2, (free.top + free.bottom) / 2]);
    const corner = map.containerPointToLatLng([free.right, free.top]);
    onMoved(areaForView([middle.lat, middle.lng], [corner.lat, corner.lng]));
  };

  useMapEvents({ dragend: report, zoomend: report });

  const lat = center?.[0];
  const lng = center?.[1];
  const goToDestination = useCallback(() => {
    if (lat !== undefined && lng !== undefined) {
      ownMove();
      map.setView(centerFor(map, [lat, lng], 13), 13, { animate: false });
    }
  }, [lat, lng, map]);
  useEffect(goToDestination, [goToDestination]);

  useEffect(() => {
    if (selection?.from === 'list') {
      const { latitude, longitude } = selection.place;
      const zoom = Math.max(map.getZoom(), 16);
      ownMove();
      touched.current = true;
      map.flyTo(centerFor(map, [latitude, longitude], zoom, 0.7), zoom, { duration: 0.8 });
    }
  }, [selection, map]);

  // The map is laid out while the modal opens, before it has its final size
  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
      if (!touched.current) {
        goToDestination();
      }
    }, 250);
    return () => clearTimeout(timer);
    // Only once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  return null;
};
