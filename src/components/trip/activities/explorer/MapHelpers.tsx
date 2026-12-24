import { useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';

import { areaForView } from '@src/components/trip/activities/explorer/explorerHelpers.ts';

import type { ExploreArea } from '@src/lib/api';

/**
 * Moves the map to a destination when it changes, and reports the area the user
 * moves the map to, so they can search it. Moves the map makes itself are not
 * reported.
 */
export const ExplorerView = ({
  center,
  focus,
  onMoved,
}: {
  center: [number, number] | null;
  focus: [number, number] | null;
  onMoved: (area: ExploreArea) => void;
}) => {
  const map = useMap();
  // Until when moves are the map's own, after it was moved to a destination or place
  const ownMoveUntil = useRef(0);
  const ownMove = () => {
    ownMoveUntil.current = Date.now() + 1500;
  };

  const report = () => {
    if (Date.now() < ownMoveUntil.current) {
      return;
    }
    const c = map.getCenter();
    const corner = map.getBounds().getNorthEast();
    onMoved(areaForView([c.lat, c.lng], [corner.lat, corner.lng]));
  };

  useMapEvents({ dragend: report, zoomend: report });

  const lat = center?.[0];
  const lng = center?.[1];
  useEffect(() => {
    if (lat !== undefined && lng !== undefined) {
      ownMove();
      map.setView([lat, lng], 13, { animate: false });
    }
     
  }, [lat, lng, map]);

  useEffect(() => {
    if (focus) {
      ownMove();
      map.flyTo(focus, Math.max(map.getZoom(), 16), { duration: 0.8 });
    }
     
  }, [focus, map]);

  // The map is laid out while the modal opens, before it has its final size
  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 250);
    return () => clearTimeout(timer);
  }, [map]);

  return null;
};
