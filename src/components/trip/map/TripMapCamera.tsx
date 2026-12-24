import { useCallback, useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';

import { areaForView } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { centerFor, freeArea } from '@src/components/trip/activities/explorer/mapView.ts';
import { boundsOf } from '@src/components/trip/map/tripMapData.ts';

import type { LatLng } from '@src/components/trip/map/tripMapData.ts';
import type { ExploreArea } from '@src/lib/api';

/** How close the map goes to a destination, and to something picked in the list */
const STOP_ZOOM = 13;
const PLACE_ZOOM = 16;

/**
 * Moves the map: to the open destination, or around the whole trip without one,
 * and to what is picked in the list. Always to the part of it the panel leaves
 * free. Reports the area people move the map to, so they can search it; moves
 * the map makes itself are not reported.
 */
export const TripMapCamera = ({
  center,
  points,
  target,
  onMoved,
}: {
  /** The open destination */
  center?: LatLng;
  /** What the whole trip consists of */
  points: LatLng[];
  /** Picked in the list; a new object each time */
  target: { position: LatLng } | null;
  onMoved: (area: ExploreArea) => void;
}) => {
  const map = useMap();
  // Until when moves are the map's own
  const ownMoveUntil = useRef(0);
  // Whether the map still shows what it was opened at
  const untouched = useRef(true);
  const ownMove = () => {
    ownMoveUntil.current = Date.now() + 1500;
  };

  const report = () => {
    if (Date.now() < ownMoveUntil.current) {
      return;
    }
    untouched.current = false;
    if (!center) {
      return;
    }
    // What people see, and not what lies under the panel
    const free = freeArea(map);
    const middle = map.containerPointToLatLng([(free.left + free.right) / 2, (free.top + free.bottom) / 2]);
    const corner = map.containerPointToLatLng([free.right, free.top]);
    onMoved(areaForView([middle.lat, middle.lng], [corner.lat, corner.lng]));
  };
  useMapEvents({ dragend: report, zoomend: report });

  // Compared by value: the entries arrive in three queries, and again whenever they are refetched
  const at = JSON.stringify(center || null);
  const around = JSON.stringify(center ? null : boundsOf(points) || null);

  // Without animation: Leaflet ignores a new view asked for while it is still animating to the last one
  const goHome = useCallback(() => {
    const stop = JSON.parse(at) as LatLng | null;
    const bounds = JSON.parse(around) as [LatLng, LatLng] | null;
    ownMove();
    if (stop) {
      map.setView(centerFor(map, stop, STOP_ZOOM), STOP_ZOOM, { animate: false });
    } else if (bounds && String(bounds[0]) === String(bounds[1])) {
      map.setView(centerFor(map, bounds[0], STOP_ZOOM), STOP_ZOOM, { animate: false });
    } else if (bounds) {
      const free = freeArea(map);
      const size = map.getSize();
      map.fitBounds(bounds, {
        paddingTopLeft: [free.left + 40, free.top + 40],
        // Names of destinations reach out to the right of their spot
        paddingBottomRight: [size.x - free.right + 80, size.y - free.bottom + 40],
        maxZoom: 14,
        animate: false,
      });
    }
  }, [map, at, around]);

  useEffect(() => {
    untouched.current = true;
    goHome();
  }, [goHome]);

  useEffect(() => {
    if (target) {
      const zoom = Math.max(map.getZoom(), PLACE_ZOOM);
      ownMove();
      untouched.current = false;
      map.flyTo(centerFor(map, target.position, zoom, 0.7), zoom, { duration: 0.8 });
    }
  }, [target, map]);

  // The window, the panel or full screen changed how large the map is
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      if (untouched.current) {
        goHome();
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, goHome]);

  return null;
};
