import { describe, expect, it } from 'vitest';

import { getDirectionsLink, getMapsLink, getMapsUrl } from '@src/lib/places';

import type { User } from '@src/types/auth';
import type { Place } from '@src/types/trips';

const googleUser = { mapsProvider: 'google' } as User;
const paris = { id: 'paris', name: 'Paris', stateName: 'Île-de-France', countryName: 'France' } as Place;

describe('getMapsUrl', () => {
  it('builds a Google Maps place link when the user prefers Google', () => {
    const url = getMapsUrl(googleUser, paris);

    expect(url).toContain('https://www.google.com/maps/place/');
    expect(url).toContain('Paris');
    expect(url).toContain('France');
  });

  it('defaults to OpenStreetMap', () => {
    expect(getMapsUrl(undefined, paris)).toContain('https://www.openstreetmap.org/search?query=');
    expect(getMapsUrl({} as User, paris)).toContain('openstreetmap.org');
  });

  it('copes with a destination that has no state', () => {
    const place = { id: 'tokyo', name: 'Tokyo', countryName: 'Japan' } as Place;

    expect(getMapsUrl(googleUser, place)).toContain('Tokyo');
    expect(getMapsUrl(undefined, place)).toContain('Tokyo');
  });
});

describe('getMapsLink', () => {
  it('builds a Google Maps search when the user prefers Google', () => {
    expect(getMapsLink(googleUser, '12 Rue de Rivoli')).toBe(
      'https://www.google.com/maps/search/?api=1&query=12%20Rue%20de%20Rivoli'
    );
  });

  it('defaults to OpenStreetMap', () => {
    expect(getMapsLink(undefined, '12 Rue de Rivoli')).toBe(
      'https://www.openstreetmap.org/search?query=12%20Rue%20de%20Rivoli'
    );
  });
});

describe('getDirectionsLink', () => {
  it('routes by car on OpenStreetMap by default', () => {
    const url = new URL(getDirectionsLink(undefined, 'Lisbon Airport', 'Rua das Flores 103') || '');

    expect(url.origin + url.pathname).toBe('https://www.openstreetmap.org/directions');
    expect(url.searchParams.get('engine')).toBe('fossgis_osrm_car');
    expect(url.searchParams.get('from')).toBe('Lisbon Airport');
    expect(url.searchParams.get('to')).toBe('Rua das Flores 103');
  });

  it('uses Google Maps directions when the user prefers Google, by bike when asked', () => {
    const url = new URL(getDirectionsLink(googleUser, 'A', 'B', 'bike') || '');

    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect(url.searchParams.get('travelmode')).toBe('bicycling');
  });

  it('has no link without both ends', () => {
    expect(getDirectionsLink(undefined, 'A', undefined)).toBeUndefined();
  });
});
