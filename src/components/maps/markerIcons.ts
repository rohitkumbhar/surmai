import L from 'leaflet';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { Icon } from '@tabler/icons-react';

const cache = new Map<string, L.DivIcon>();

const escaped = (title: string) => title.replace(/[<>&"]/g, '');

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
  const label = title ? ` aria-label="${escaped(title)}"` : '';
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

export type DotSize = 'minor' | 'normal' | 'selected';

/** The width of the pin, and of what is drawn in the middle of it: a dot is easier to hit than it looks */
const DOT_SIZES: Record<DotSize, [number, number]> = { minor: [24, 11], normal: [26, 26], selected: [42, 42] };

/**
 * A small round white pin with a colored icon, for what is only a suggestion:
 * lighter than the solid pins of what somebody chose. A picked one is larger
 * and filled, and a minor one just a dot.
 */
export const buildDotIcon = ({
  icon,
  color,
  className,
  title,
  size,
}: {
  icon: Icon;
  color: string;
  className: string;
  title: string;
  size: DotSize;
}): L.DivIcon => {
  const cacheKey = `dot|${color}|${className}|${title}|${size}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const [width, drawn] = DOT_SIZES[size];
  const filled = size !== 'normal';
  const svg =
    size === 'minor'
      ? ''
      : renderToStaticMarkup(
          createElement(icon, { size: Math.round(drawn * 0.55), color: filled ? 'white' : color, stroke: 2 })
        );
  const divIcon = L.divIcon({
    className: `surmai-map-marker ${className}`,
    html: `<div role="img" aria-label="${escaped(title)}" class="surmai-map-dot" style="
      width: ${drawn}px;
      height: ${drawn}px;
      margin: ${(width - drawn) / 2}px;
      border-color: ${filled ? 'white' : color};
      background: ${filled ? color : 'white'};
    ">${svg}</div>`,
    iconSize: [width, width],
    iconAnchor: [width / 2, width / 2],
    popupAnchor: [0, -drawn / 2],
  });
  cache.set(cacheKey, divIcon);
  return divIcon;
};

/** A destination of the trip: its number and name. */
export const buildStopIcon = (number: number, name: string): L.DivIcon => {
  const cacheKey = `stop|${number}|${name}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const divIcon = L.divIcon({
    className: 'surmai-map-stop',
    html: renderToStaticMarkup(
      createElement('div', null, createElement('span', null, number), createElement('b', null, name))
    ),
    // As wide as the name; maps.css puts the number on the spot
    iconSize: undefined,
  });
  cache.set(cacheKey, divIcon);
  return divIcon;
};
