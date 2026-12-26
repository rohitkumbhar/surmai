import { useCallback, useSyncExternalStore } from 'react';
import { useMap } from 'react-leaflet';

/** How close the map is, kept up to date. */
export const useZoom = () => {
  const map = useMap();
  const subscribe = useCallback(
    (changed: () => void) => {
      map.on('zoomend', changed);
      return () => {
        map.off('zoomend', changed);
      };
    },
    [map]
  );
  return useSyncExternalStore(subscribe, () => map.getZoom());
};
