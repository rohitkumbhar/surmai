import { Anchor, Stack, Text } from '@mantine/core';
import L from 'leaflet';
import { useEffect, useMemo } from 'react';
import { CircleMarker, MapContainer, Polyline, Popup, useMap } from 'react-leaflet';
import { Link } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import classes from '@src/pages/TravelBoard/TravelBoard.module.css';

import type { FlightRoute, MapPlace } from '@src/pages/TravelBoard/boardStats.ts';

type Point = [number, number];

/**
 * A longitude to draw everything around, chosen so the points span as little
 * of the globe as they can: a flight from Seattle to Osaka then crosses the
 * Pacific, not the whole map.
 */
const centreLongitude = (longitudes: number[]) => {
  let best = 0;
  let bestSpan = Infinity;
  for (const candidate of longitudes) {
    const shifted = longitudes.map((lng) => wrapAround(lng, candidate));
    const span = Math.max(...shifted) - Math.min(...shifted);
    if (span < bestSpan) {
      bestSpan = span;
      best = candidate;
    }
  }
  return best;
};

const wrapAround = (lng: number, centre: number) => {
  let value = lng;
  while (value - centre > 180) value -= 360;
  while (value - centre < -180) value += 360;
  return value;
};

/** A gentle curve over the straight line between two airports, worked out in map pixels. */
const arc = (map: L.Map, from: Point, to: Point): Point[] => {
  const zoom = 4;
  const a = map.project(from, zoom);
  const b = map.project(to, zoom);
  const length = a.distanceTo(b) || 1;
  const middle = a.add(b).divideBy(2);
  const d = b.subtract(a);
  const bend = length * 0.18;
  // bow the curve upwards, away from the equator on the map
  const control = L.point(middle.x - (d.y / length) * bend, middle.y - (Math.abs(d.x) / length) * bend);
  const points: Point[] = [];
  for (let step = 0; step <= 40; step++) {
    const t = step / 40;
    const x = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * control.x + t * t * b.x;
    const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * control.y + t * t * b.y;
    const at = map.unproject(L.point(x, y), zoom);
    points.push([at.lat, at.lng]);
  }
  return points;
};

const Layers = ({
  routes,
  places,
  placeLabel,
}: {
  routes: FlightRoute[];
  places: MapPlace[];
  placeLabel: (place: MapPlace) => string;
}) => {
  const map = useMap();
  const centre = useMemo(
    () =>
      centreLongitude([
        ...places.map((place) => place.lng),
        ...routes.flatMap((route) => [route.from.lng, route.to.lng]),
      ]),
    [places, routes]
  );
  const at = (lat: number, lng: number): Point => [lat, wrapAround(lng, centre)];
  const drawn = routes.map((route) => ({
    route,
    points: arc(map, at(route.from.lat, route.from.lng), at(route.to.lat, route.to.lng)),
  }));

  useEffect(() => {
    const points: Point[] = [
      ...places.map((place) => at(place.lat, place.lng)),
      ...routes.flatMap((route) => [at(route.from.lat, route.from.lng), at(route.to.lat, route.to.lng)]),
    ];
    if (points.length === 0) {
      map.setView([25, 0], 1);
    } else if (points.length === 1) {
      map.setView(points[0], 5);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 6 });
    }
    // the points are worked out from places and routes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, places, routes, centre]);

  return (
    <>
      {drawn.map(({ route, points }) => (
        <Polyline
          key={`${route.from.code}-${route.to.code}`}
          positions={points}
          pathOptions={{ className: 'surmai-route', weight: 2, opacity: 0.85 }}
        />
      ))}
      {places.map((place) => (
        <CircleMarker
          key={place.id}
          center={at(place.lat, place.lng)}
          radius={6}
          pathOptions={{ className: 'surmai-place', weight: 2, fillOpacity: 1 }}
        >
          <Popup>
            <Stack gap={2}>
              <Text size="sm" fw={600}>
                {placeLabel(place)}
              </Text>
              {place.trips.map((trip) => (
                <Anchor key={trip.id} component={Link} to={`/trips/${trip.id}`} size="xs">
                  {trip.name}
                </Anchor>
              ))}
            </Stack>
          </Popup>
        </CircleMarker>
      ))}
    </>
  );
};

/** Where you went: every destination as a dot, and every flight as a curve between its airports. */
export const BoardMap = ({
  routes,
  places,
  label,
  placeLabel,
}: {
  routes: FlightRoute[];
  places: MapPlace[];
  label: string;
  placeLabel: (place: MapPlace) => string;
}) => (
  <div className={classes.map} role="region" aria-label={label}>
    <MapContainer
      center={[25, 0]}
      zoom={1}
      scrollWheelZoom={false}
      worldCopyJump
      style={{ height: '100%', width: '100%' }}
    >
      <SurmaiTileLayer />
      <Layers routes={routes} places={places} placeLabel={placeLabel} />
    </MapContainer>
  </div>
);
