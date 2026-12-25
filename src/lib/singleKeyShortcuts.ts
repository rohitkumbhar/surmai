const KEY = 'surmai-single-key-shortcuts';

/**
 * Whether one key alone, such as N, does something. On unless turned off on
 * this device: with speech input or a tremor it is easy to press one by
 * accident. Shortcuts with Ctrl or Cmd always work.
 */
export const singleKeyShortcutsOn = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true; // storage is blocked
  }
};

export const saveSingleKeyShortcuts = (on: boolean) => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Storage is blocked: they stay on
  }
};
