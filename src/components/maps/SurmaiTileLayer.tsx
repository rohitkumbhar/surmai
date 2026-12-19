import { TileLayer } from 'react-leaflet';

import '@src/components/maps/maps.css';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { resolveMapTiles } from '@src/components/maps/tiles.ts';

/** The map tiles, from the server the administrator configured. Use it on every map. */
export const SurmaiTileLayer = () => {
  const { mapTiles } = useSurmaiContext();
  const { url, attribution } = resolveMapTiles(mapTiles);
  return <TileLayer key={url} url={url} attribution={attribution} />;
};
