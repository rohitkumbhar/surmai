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

/** Has a popup open clear of the panel. */
export const popupPadding = (map: LeafletMap) => {
  const free = freeArea(map);
  return {
    autoPanPaddingTopLeft: [free.left + 10, 10] as PointExpression,
    autoPanPaddingBottomRight: [10, map.getSize().y - free.bottom + 10] as PointExpression,
  };
};

/**
 * How much of the view was not in an earlier one, from 0 to 1. `offset` is how
 * far the middle of the earlier one is from the middle of this one, in pixels.
 */
export const newGround = (
  offset: { x: number; y: number },
  view: { x: number; y: number },
  /** How many levels closer the map is now; negative when it is further away */
  zoomedBy: number
) => {
  const scale = 2 ** zoomedBy;
  const shared = (by: number, length: number) => {
    const reach = (length * scale) / 2;
    return Math.max(0, Math.min(length / 2, by + reach) - Math.max(-length / 2, by - reach)) / length;
  };
  return 1 - shared(offset.x, view.x) * shared(offset.y, view.y);
};

/** Pixels between two pins that both have room */
const ROOM = 24;

/**
 * The places that would lie on top of a better known one at this zoom, which
 * the map shows as plain dots until it is closer.
 */
export const crowdedOut = (
  places: { id: string; fame?: number; position: { x: number; y: number } }[]
): Set<string> => {
  const shown: { x: number; y: number }[] = [];
  const out = new Set<string>();
  for (const { id, position } of [...places].sort((a, b) => (b.fame || 0) - (a.fame || 0))) {
    if (shown.some((other) => Math.hypot(other.x - position.x, other.y - position.y) < ROOM)) {
      out.add(id);
    } else {
      shown.push(position);
    }
  }
  return out;
};

/** Scrolls the list to show one of its entries. Not the page around it, as scrollIntoView would. */
export const showInList = (entry: HTMLElement) => {
  const list = entry.closest('[data-list]');
  if (!list) {
    return;
  }
  const [inner, outer] = [entry.getBoundingClientRect(), list.getBoundingClientRect()];
  list.scrollTop += Math.min(0, inner.top - outer.top) || Math.max(0, inner.bottom - outer.bottom);
  list.scrollLeft += Math.min(0, inner.left - outer.left) || Math.max(0, inner.right - outer.right);
};
