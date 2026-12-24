import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

import type { Marker } from 'leaflet';
import type { RefObject } from 'react';

/**
 * Opens the details of a pin picked in the list beside the map, once the map has
 * arrived at it. `picked` is a new object each time, so picking the same one
 * again opens it again.
 */
export const useOpenPopup = (markers: RefObject<Map<string, Marker>>, picked: { key: string } | null) => {
  const map = useMap();
  useEffect(() => {
    if (!picked) {
      return;
    }
    const open = () => markers.current.get(picked.key)?.openPopup();
    // Not the one that is open already, since closing it would unpick the place
    if (!markers.current.get(picked.key)?.isPopupOpen()) {
      map.closePopup();
    }
    map.once('moveend', open);
    const timer = setTimeout(open, 1000);
    return () => {
      map.off('moveend', open);
      clearTimeout(timer);
    };
  }, [picked, map, markers]);
};
