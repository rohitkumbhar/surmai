import type { Map as LeafletMap, PointExpression } from 'leaflet';

/**
 * The part of the map the search panel leaves free, in pixels from its top left
 * corner: the panel lies beside it on a wide screen and over the bottom of it
 * on a phone.
 */
export const freeArea = (map: LeafletMap) => {
  const container = map.getContainer();
  const whole = container.getBoundingClientRect();
  const free = { left: 0, top: 0, right: whole.width, bottom: whole.height };
  const explorer = container.closest('[data-explorer]');
  const panel = explorer?.querySelector('[data-explorer-panel]')?.getBoundingClientRect();
  if (panel && panel.width > 0) {
    if (panel.width < whole.width * 0.9) {
      free.left = Math.min(whole.width, panel.right - whole.left);
    } else {
      // Where the sheet is going, which it may still be on its way to
      const height = parseFloat(getComputedStyle(explorer!).getPropertyValue('--sheet-height'));
      free.bottom = height ? whole.height * (1 - height / 100) : Math.max(0, panel.top - whole.top);
    }
  }
  return free;
};

/**
 * Where the map's own center has to be for a position to show in the middle of
 * the free area, or lower in it to leave room for a popup above.
 */
export const centerFor = (map: LeafletMap, position: [number, number], zoom: number, height = 0.5) => {
  const free = freeArea(map);
  const size = map.getSize();
  const offset: PointExpression = [
    (free.left + free.right) / 2 - size.x / 2,
    free.top + (free.bottom - free.top) * height - size.y / 2,
  ];
  return map.unproject(map.project(position, zoom).subtract(offset), zoom);
};
