import { useRef, useState } from 'react';

import type { MouseEvent, PointerEvent, RefObject } from 'react';

/** How much of the explorer the sheet takes up on a phone, in percent of its height */
export const SHEET_SIZES = { low: 14, half: 58, full: 94 };
export type SheetSize = keyof typeof SHEET_SIZES;

const ORDER: SheetSize[] = ['low', 'half', 'full'];
/** Pixels a finger may move and still have tapped */
const TAP = 6;
/** Pixels per millisecond from which letting go counts as a flick */
const FLICK = 0.2;

/** The size a sheet let go of comes to rest at: the nearest, or the next one when it was flicked there. */
export const settle = (percent: number, velocity: number): SheetSize => {
  if (Math.abs(velocity) >= FLICK) {
    // Up the screen is a negative speed, and a taller sheet
    return velocity < 0
      ? ORDER.find((size) => SHEET_SIZES[size] > percent) || 'full'
      : [...ORDER].reverse().find((size) => SHEET_SIZES[size] < percent) || 'low';
  }
  return ORDER.reduce((nearest, size) =>
    Math.abs(SHEET_SIZES[size] - percent) < Math.abs(SHEET_SIZES[nearest] - percent) ? size : nearest
  );
};

/**
 * The search panel as a sheet to pull up and down on a phone. Its height is a
 * CSS variable on the element around the map, which only the styles for a phone
 * use, and which the buttons of the map go by as well. It is set directly while
 * dragging, since rendering all the pins for each move would be too slow.
 */
export const useBottomSheet = (panel: RefObject<HTMLElement | null>) => {
  const [size, setSize] = useState<SheetSize>('half');
  const drag = useRef<{ y: number; percent: number; lastY: number; lastTime: number; velocity: number } | null>(null);
  // A drag that ends over a button is no tap on it
  const dragged = useRef(false);

  const around = () => panel.current?.parentElement;
  const setHeight = (percent: number) => around()?.style.setProperty('--sheet-height', `${percent}%`);

  const goTo = (next: SheetSize) => {
    setHeight(SHEET_SIZES[next]);
    setSize(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    const whole = around()?.clientHeight;
    if (!whole || !event.isPrimary) {
      return;
    }
    // By what was pressed, since that is what gets the click afterwards: the buttons have to stay buttons
    (event.target as Element).setPointerCapture(event.pointerId);
    const percent = ((panel.current?.clientHeight || 0) / whole) * 100;
    drag.current = { y: event.clientY, percent, lastY: event.clientY, lastTime: event.timeStamp, velocity: 0 };
  };

  const position = (event: PointerEvent<HTMLElement>) => {
    const whole = around()?.clientHeight || 1;
    const percent = drag.current!.percent + ((drag.current!.y - event.clientY) / whole) * 100;
    return Math.min(SHEET_SIZES.full, Math.max(SHEET_SIZES.low, percent));
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || (!dragged.current && Math.abs(event.clientY - current.y) < TAP)) {
      return;
    }
    dragged.current = true;
    around()?.setAttribute('data-dragging', '');
    current.velocity = (event.clientY - current.lastY) / Math.max(1, event.timeStamp - current.lastTime);
    current.lastY = event.clientY;
    current.lastTime = event.timeStamp;
    setHeight(position(event));
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (current && dragged.current) {
      around()?.removeAttribute('data-dragging');
      // One that rested before it was let go of was not flicked
      const velocity = event.timeStamp - current.lastTime > 100 ? 0 : current.velocity;
      goTo(settle(position(event), velocity));
    }
    drag.current = null;
    // The click of this very drag comes right after; a later one is meant
    setTimeout(() => {
      dragged.current = false;
    }, 50);
  };

  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (dragged.current) {
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return {
    size,
    goTo,
    /** For the part of the sheet it is pulled by */
    dragProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture },
    /** For the handle, which can also be tapped or pressed with the keyboard */
    toggle: () => goTo(size === 'full' ? 'half' : 'full'),
  };
};
