import { useState } from 'react';

const keyFor = (tripId: string) => `surmai-notes-folds-${tripId}`;

const read = (tripId: string): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(keyFor(tripId)) || '{}') || {};
  } catch {
    return {}; // storage is blocked, or holds something else
  }
};

/**
 * Which parts of the Notes tab the reader opened or folded, remembered for the
 * trip on this device. A part nobody touched follows `openByDefault`.
 */
export const useFolds = (tripId: string, parts: string[], openByDefault: (part: string) => boolean) => {
  const [chosen, setChosen] = useState(() => read(tripId));
  const open = parts.filter((part) => chosen[part] ?? openByDefault(part));

  const choose = (choices: Record<string, boolean>) => {
    const next = { ...chosen, ...choices };
    setChosen(next);
    try {
      localStorage.setItem(keyFor(tripId), JSON.stringify(next));
    } catch {
      // Storage is blocked: the choice lasts until the page is closed
    }
  };

  return {
    open,
    /** Takes the parts that are open now, as the accordion reports them. */
    setOpen: (parts_: string[]) =>
      choose(
        Object.fromEntries(
          parts.filter((part) => parts_.includes(part) !== open.includes(part)).map((part) => [part, parts_.includes(part)])
        )
      ),
    unfold: (part: string) => {
      if (chosen[part] !== true) choose({ [part]: true });
    },
  };
};
