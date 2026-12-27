import { Control } from 'leaflet';
import { useTranslation } from 'react-i18next';
import { TileLayer } from 'react-leaflet';

import '@src/components/maps/maps.css';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { resolveMapTiles } from '@src/components/maps/tiles.ts';
import i18n from '@src/lib/i18n.ts';

// Leaflet's own zoom buttons, on every map. Read when a map opens, so in the language of that moment
Object.defineProperties(Control.Zoom.prototype.options, {
  zoomInTitle: { get: () => i18n.t('pdf_zoom_in', 'Zoom in') },
  zoomOutTitle: { get: () => i18n.t('pdf_zoom_out', 'Zoom out') },
});

/** The host map pictures are loaded from, said on every map so nobody has to guess. */
const tileHost = (url: string) => {
  try {
    return new URL(url.replace(/\{[a-z]\}/g, '0')).host;
  } catch {
    return undefined;
  }
};

/** The map tiles, from the server the administrator configured. Use it on every map. */
export const SurmaiTileLayer = () => {
  const { t } = useTranslation();
  const { mapTiles } = useSurmaiContext();
  const { url, attribution } = resolveMapTiles(mapTiles);
  const host = tileHost(url);
  const credit = [attribution, host && t('map_tiles_host', 'Tiles: {{host}}', { host })].filter(Boolean).join(' · ');
  return <TileLayer key={url} url={url} attribution={credit} />;
};
