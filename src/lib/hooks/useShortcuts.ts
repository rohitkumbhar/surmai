import { useEffect, useRef } from 'react';

/** Whether a key press is someone typing, which shortcuts leave alone. */
export const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const dialogOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');

/**
 * Keyboard shortcuts, keyed by `event.key` in lower case, with `mod+` for
 * Ctrl or Cmd. Plain keys do nothing while typing in a field or while a dialog
 * is open; `mod+` keys always work.
 */
export const useShortcuts = (map: Record<string, (event: KeyboardEvent) => void>, enabled = true) => {
  const current = useRef(map);
  useEffect(() => {
    current.current = map;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.isComposing) return;
      const mod = event.ctrlKey || event.metaKey;
      const handler = current.current[`${mod ? 'mod+' : ''}${event.key.toLowerCase()}`];
      if (!handler) return;
      if (!mod && (isTypingTarget(event.target) || dialogOpen())) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
};
