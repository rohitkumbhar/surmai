import L from 'leaflet';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { Icon } from '@tabler/icons-react';

const cache = new Map<string, L.DivIcon>();

/**
 * A round map pin with a white icon on a colored background. The class names
 * say what the pin stands for, so pins can be styled and found by type.
 */
export const buildMarkerIcon = ({
  key,
  icon,
  color,
  className,
  title,
  size = 30,
}: {
  key: string;
  icon: Icon;
  color: string;
  className: string;
  title?: string;
  /** In pixels; the pin's point stays where it is */
  size?: number;
}): L.DivIcon => {
  const cacheKey = `${key}|${color}|${className}|${title || ''}|${size}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const svg = renderToStaticMarkup(createElement(icon, { size: Math.round(size * 0.53), color: 'white', stroke: 2 }));
  const label = title ? ` aria-label="${title.replace(/[<>&"]/g, '')}"` : '';
  const divIcon = L.divIcon({
    className: `surmai-map-marker ${className}`,
    html: `<div role="img"${label} style="
      background: ${color};
      width: ${size}px;
      height: ${size}px;
      border-radius: 50% 50% 50% 0;
      transform: rotate(-45deg);
      border: 2px solid white;
      box-shadow: 0 2px 6px rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
    "><div style="transform: rotate(45deg); display: flex;">${svg}</div></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, 2 - size],
  });
  cache.set(cacheKey, divIcon);
  return divIcon;
};
