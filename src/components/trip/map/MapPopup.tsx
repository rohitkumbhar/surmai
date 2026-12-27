import { useEffect, useRef } from 'react';
import { Popup, useMap } from 'react-leaflet';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { popupPadding } from '@src/components/trip/activities/explorer/mapView.ts';

import type { Popup as LeafletPopup } from 'leaflet';
import type { ReactNode } from 'react';

/** How long a popup may move the map to show all of itself, in milliseconds */
const OPENING = 300;

/**
 * The details of a pin. The map makes room for them when they open, and only
 * then: Leaflet would do so each time they are drawn again, and pull the map
 * back to them while people move it.
 */
export const MapPopup = ({ children }: { children: ReactNode }) => {
  const map = useMap();
  const { isMobile } = useSurmaiContext();
  const popup = useRef<LeafletPopup>(null);

  useEffect(() => {
    const current = popup.current;
    if (!current) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const opened = () => {
      timer = setTimeout(() => {
        current.options.autoPan = false;
      }, OPENING);
    };
    const closed = () => {
      clearTimeout(timer);
      current.options.autoPan = true;
    };
    current.on({ add: opened, remove: closed });
    return () => {
      closed();
      current.off({ add: opened, remove: closed });
    };
  }, []);

  return (
    // There is little map to spare on a phone
    <Popup ref={popup} {...popupPadding(map)} maxWidth={isMobile ? 230 : 300}>
      {children}
    </Popup>
  );
};
