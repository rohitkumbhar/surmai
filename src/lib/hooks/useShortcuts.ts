import { useEffect, useRef } from 'react';

import { singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';

/** Whether a key press is someone typing, which shortcuts leave alone. */
export const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const dialogOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');

/**
 * Keyboard shortcuts, keyed by `event.key` in lower case, with `mod+` for
 * Ctrl or Cmd. None work while a dialog is open, which may hold a half-filled
 * form; plain keys do nothing while typing in a field either, or when they are
 * turned off in the profile.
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
      if (!mod && (isTypingTarget(event.target) || !singleKeyShortcutsOn())) return;
      if (dialogOpen()) {
        // Keep the browser's own Ctrl+K from taking over instead
        if (mod) event.preventDefault();
        return;
      }
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
};
