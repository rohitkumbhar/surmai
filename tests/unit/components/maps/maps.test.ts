import { IconActivity, IconCar, IconParking, IconPlaneInflight, IconTent, IconTrain } from '@tabler/icons-react';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TILE_ATTRIBUTION,
  DEFAULT_TILE_URL,
  isValidTileUrl,
  resolveMapTiles,
  sanitizeAttribution,
} from '@src/components/maps/tiles';
import { iconForEntry, markerIconFor } from '@src/components/trip/map/tripMarkerIcons';

describe('isValidTileUrl', () => {
  it('accepts http(s) templates with the placeholders', () => {
    expect(isValidTileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
    expect(isValidTileUrl('http://tiles.local:8080/{s}/{z}/{x}/{y}{r}.png')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isValidTileUrl(undefined)).toBe(false);
    expect(isValidTileUrl('https://tile.openstreetmap.org/tile.png')).toBe(false);
    expect(isValidTileUrl('javascript:alert(1)//{z}/{x}/{y}')).toBe(false);
    expect(isValidTileUrl('/tiles/{z}/{x}/{y}.png')).toBe(false);
  });
});

describe('sanitizeAttribution', () => {
  it('keeps text and web links', () => {
    expect(sanitizeAttribution(DEFAULT_TILE_ATTRIBUTION)).toContain(
      '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    );
  });

  it('drops scripts, handlers and other links', () => {
    const cleaned = sanitizeAttribution(
      '<img src=x onerror=alert(1)><script>alert(2)</script><a href="javascript:alert(3)" onclick="x()">Tiles</a>'
    );
    expect(cleaned).not.toMatch(/img|script|onerror|onclick|javascript/);
    expect(cleaned).toContain('Tiles');
  });
});

describe('resolveMapTiles', () => {
  it('uses OpenStreetMap when nothing usable is configured', () => {
    const fallback = { url: DEFAULT_TILE_URL, attribution: DEFAULT_TILE_ATTRIBUTION };
    expect(resolveMapTiles(undefined)).toEqual(fallback);
    expect(resolveMapTiles({ url: 'not a url', attribution: 'x' })).toEqual(fallback);
  });

  it('uses the configured server with a cleaned attribution', () => {
    expect(
      resolveMapTiles({ url: 'https://tiles.example.org/{z}/{x}/{y}.png', attribution: 'Ours<script>x</script>' })
    ).toEqual({ url: 'https://tiles.example.org/{z}/{x}/{y}.png', attribution: 'Ours' });
  });
});

describe('trip marker icons', () => {
  it('picks an icon for each kind of entry', () => {
    expect(iconForEntry({ entryType: 'transportation', kind: 'flight' })).toBe(IconPlaneInflight);
    expect(iconForEntry({ entryType: 'transportation', kind: 'train' })).toBe(IconTrain);
    expect(iconForEntry({ entryType: 'transportation', kind: 'rental_car' })).toBe(IconCar);
    expect(iconForEntry({ entryType: 'transportation', kind: 'parking' })).toBe(IconParking);
    expect(iconForEntry({ entryType: 'lodging', kind: 'camp_site' })).toBe(IconTent);
    expect(iconForEntry({ entryType: 'activity', kind: 'activity' })).toBe(IconActivity);
  });

  it('marks the pin with its entry type and role', () => {
    const icon = markerIconFor({ entryType: 'lodging', kind: 'hotel', name: 'Hotel <Sunset>', role: 'place' });
    expect(icon.options.className).toContain('surmai-map-marker-lodging');
    expect(icon.options.className).toContain('surmai-map-marker-place');
    expect(String(icon.options.html)).toContain('<svg');
    expect(String(icon.options.html)).toContain('aria-label="Hotel Sunset"');
  });

  it('colors the two ends of a journey differently', () => {
    const origin = markerIconFor({ entryType: 'transportation', kind: 'flight', name: 'A', role: 'origin' });
    const destination = markerIconFor({ entryType: 'transportation', kind: 'flight', name: 'A', role: 'destination' });
    expect(origin.options.html).not.toEqual(destination.options.html);
  });
});
