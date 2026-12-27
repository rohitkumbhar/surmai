import L from 'leaflet';
import { Circle, Marker } from 'react-leaflet';

import type { MyLocation } from '@src/components/trip/map/useMyLocation.ts';

const icon = L.divIcon({ className: 'surmai-map-me', html: '<div></div>', iconSize: [18, 18] });

/** Where the device is, with a circle for how far off that may be. */
export const MyLocationMarker = ({ location }: { location: MyLocation }) => (
  <>
    <Circle
      center={location.position}
      radius={location.accuracy}
      interactive={false}
      pathOptions={{ color: '#1a73e8', weight: 1, opacity: 0.4, fillOpacity: 0.12 }}
    />
    <Marker position={location.position} icon={icon} interactive={false} keyboard={false} zIndexOffset={9000} />
  </>
);
