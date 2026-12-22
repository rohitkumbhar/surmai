import DOMPurify from 'dompurify';

import type { MapTilesSettings } from '@src/types/settings.ts';

export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Whether a tile URL template is an http(s) address with the {z}, {x} and {y} placeholders. */
export const isValidTileUrl = (value: string | undefined): boolean => {
  if (!value || !['{z}', '{x}', '{y}'].every((placeholder) => value.includes(placeholder))) {
    return false;
  }
  try {
    const url = new URL(value.replace(/\{[a-z]\}/g, '0'));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Leaflet writes the attribution into the page as HTML, so only text, links and
 * simple formatting are kept from what the administrator entered.
 */
export const sanitizeAttribution = (html: string): string =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['a', 'b', 'i', 'em', 'strong', 'span'],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });

/** The tile server every map uses: the one the administrator chose, or OpenStreetMap. */
export const resolveMapTiles = (settings: MapTilesSettings | undefined): MapTilesSettings => {
  if (!settings || !isValidTileUrl(settings.url)) {
    return { url: DEFAULT_TILE_URL, attribution: DEFAULT_TILE_ATTRIBUTION };
  }
  return { url: settings.url, attribution: sanitizeAttribution(settings.attribution || '') };
};
