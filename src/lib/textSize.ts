export const textSizes = ['standard', 'large', 'larger'] as const;
export type TextSize = (typeof textSizes)[number];

const KEY = 'surmai-text-size';

const isTextSize = (value: unknown): value is TextSize => textSizes.includes(value as TextSize);

/**
 * The text size chosen on this device. It is not kept with the account: the
 * size that suits a phone is too big for the same person's desktop.
 */
export const savedTextSize = (): TextSize => {
  try {
    const saved = localStorage.getItem(KEY);
    return isTextSize(saved) ? saved : 'standard';
  } catch {
    return 'standard'; // storage is blocked
  }
};

/** Sets the size on the page; index.css says what each one means. */
export const applyTextSize = (size: TextSize) => {
  document.documentElement.dataset.textSize = size;
};

export const saveTextSize = (size: TextSize) => {
  applyTextSize(size);
  try {
    localStorage.setItem(KEY, size);
  } catch {
    // Storage is blocked: the size lasts until the page is closed
  }
};
