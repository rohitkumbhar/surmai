import { TileLayer } from 'react-leaflet';

import '@src/components/maps/maps.css';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { resolveMapTiles } from '@src/components/maps/tiles.ts';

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
  const { mapTiles } = useSurmaiContext();
  const { url, attribution } = resolveMapTiles(mapTiles);
  const host = tileHost(url);
  const credit = [attribution, host && `Tiles: ${host}`].filter(Boolean).join(' · ');
  return <TileLayer key={url} url={url} attribution={credit} />;
};
