import { useCallback, useEffect, useRef, useState } from 'react';

import type { LatLng } from '@src/components/trip/map/tripMapData.ts';

export type MyLocation = {
  position: LatLng;
  /** How far off it may be, in meters */
  accuracy: number;
};

/** Why there is no location: browsers only give it to pages opened over https, and only when allowed to. */
export type LocationProblem = 'insecure' | 'denied' | 'unavailable';

/**
 * Where the device is, from when it is first asked for until the map is closed.
 * It stays in the browser. `target` is a new object each time the map should go
 * there.
 */
export const useMyLocation = (onProblem: (problem: LocationProblem) => void) => {
  const [location, setLocation] = useState<MyLocation | null>(null);
  const [target, setTarget] = useState<{ position: LatLng } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const watch = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watch.current !== null) {
      navigator.geolocation.clearWatch(watch.current);
      watch.current = null;
    }
  }, []);
  useEffect(() => stop, [stop]);

  const locate = () => {
    if (!globalThis.isSecureContext || !navigator.geolocation) {
      onProblem('insecure');
      return;
    }
    if (watch.current !== null) {
      // Followed already: go to where it is now, or wait for the first answer
      if (location) {
        setTarget({ position: location.position });
      }
      return;
    }

    setWaiting(true);
    let found = false;
    watch.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const position: LatLng = [coords.latitude, coords.longitude];
        setLocation({ position, accuracy: coords.accuracy });
        if (!found) {
          found = true;
          setWaiting(false);
          setTarget({ position });
        }
      },
      (error) => {
        const denied = error.code === error.PERMISSION_DENIED;
        // Lost for a moment, as in a tunnel. The last one is still the best there is.
        if (found && !denied) {
          return;
        }
        stop();
        setWaiting(false);
        setLocation(null);
        onProblem(denied ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }
    );
  };

  return { location, target, waiting, locate };
};
