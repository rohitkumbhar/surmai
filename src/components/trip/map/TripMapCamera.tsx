import { useCallback, useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';

import { areaForView } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { centerFor, freeArea, newGround } from '@src/components/trip/activities/explorer/mapView.ts';
import { boundsOf } from '@src/components/trip/map/tripMapData.ts';

import type { LatLng } from '@src/components/trip/map/tripMapData.ts';
import type { ExploreArea } from '@src/lib/api';
import type { LatLng as LeafletLatLng } from 'leaflet';

/** How close the map goes to a destination, and to something picked in the list */
const STOP_ZOOM = 13;
const PLACE_ZOOM = 16;
/** Close enough to see the streets around where the device is */
const HERE_ZOOM = 15;

/** How much of the view has to be new for a search of it to be offered, and how many levels closer */
const NEW_GROUND = 0.4;
const MUCH_CLOSER = 2;

/**
 * Moves the map: to the open destination, or around the whole trip without one,
 * and to what is picked in the list. Always to the part of it the panel leaves
 * free. Reports the area people move the map to, so they can search it, once it
 * is well away from what was searched; moves the map makes itself are not reported.
 */
export const TripMapCamera = ({
  center,
  points,
  target,
  here,
  searched,
  onMoved,
}: {
  /** The open destination */
  center?: LatLng;
  /** What the whole trip consists of */
  points: LatLng[];
  /** Picked in the list; a new object each time */
  target: { position: LatLng } | null;
  /** Where the device is, when the map should go there; a new object each time */
  here: { position: LatLng } | null;
  /** What was last searched */
  searched: ExploreArea | null;
  /** The area to offer a search of, or null when the map is back near the last one */
  onMoved: (area: ExploreArea | null) => void;
}) => {
  const map = useMap();
  // Until when moves are the map's own
  const ownMoveUntil = useRef(0);
  // Whether the map still shows what it was opened at
  const untouched = useRef(true);
  const ownMove = () => {
    ownMoveUntil.current = Date.now() + 1500;
  };
  // Whether people moved the map, which may still be gliding to a stop
  const moved = useRef(false);
  // Whether the map is on its way to something picked in the list
  const arriving = useRef(false);
  // The view that was searched, or that the map went to by itself
  const known = useRef<{ center: LeafletLatLng; zoom: number } | null>(null);
  const remember = useCallback(() => {
    known.current = { center: map.getCenter(), zoom: map.getZoom() };
  }, [map]);

  const isFar = (free: ReturnType<typeof freeArea>) => {
    if (!known.current) {
      return true;
    }
    const zoom = map.getZoom();
    const zoomedBy = zoom - known.current.zoom;
    // Not by what is free then and now, which changes with the sheet
    const offset = map.project(known.current.center, zoom).subtract(map.project(map.getCenter(), zoom));
    const view = { x: Math.max(150, free.right - free.left), y: Math.max(150, free.bottom - free.top) };
    return zoomedBy >= MUCH_CLOSER || newGround(offset, view, zoomedBy) > NEW_GROUND;
  };

  const report = () => {
    const byPeople = moved.current;
    moved.current = false;
    if (arriving.current) {
      arriving.current = false;
      remember();
      onMoved(null);
      return;
    }
    if (!byPeople || Date.now() < ownMoveUntil.current) {
      return;
    }
    untouched.current = false;
    if (!center) {
      return;
    }
    // What people see, and not what lies under the panel
    const free = freeArea(map);
    if (!isFar(free)) {
      onMoved(null);
      return;
    }
    const middle = map.containerPointToLatLng([(free.left + free.right) / 2, (free.top + free.bottom) / 2]);
    const corner = map.containerPointToLatLng([free.right, free.top]);
    onMoved(areaForView([middle.lat, middle.lng], [corner.lat, corner.lng]));
  };
  const people = () => {
    moved.current = true;
  };
  useMapEvents({ dragend: people, zoomend: people, moveend: report });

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
    remember();
  }, [goHome, remember]);

  useEffect(() => {
    remember();
  }, [searched, remember]);

  useEffect(() => {
    if (target) {
      const zoom = Math.max(map.getZoom(), PLACE_ZOOM);
      ownMove();
      untouched.current = false;
      arriving.current = true;
      map.flyTo(centerFor(map, target.position, zoom, 0.7), zoom, { duration: 0.8 });
    }
  }, [target, map]);

  // As if people had moved the map there, since what is around them may not have been searched
  useEffect(() => {
    if (here) {
      const zoom = Math.max(map.getZoom(), HERE_ZOOM);
      ownMoveUntil.current = 0;
      arriving.current = false;
      moved.current = true;
      // Once the pins listen again, which they do not while the page is being drawn
      requestAnimationFrame(() => map.closePopup());
      map.flyTo(centerFor(map, here.position, zoom), zoom, { duration: 0.8 });
    }
  }, [here, map]);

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
