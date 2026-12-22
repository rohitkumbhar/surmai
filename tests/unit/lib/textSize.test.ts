import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyTextSize, savedTextSize, saveTextSize } from '@src/lib/textSize';

const onPage = () => document.documentElement.dataset.textSize;

describe('text size', () => {
  beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.textSize;
  });

  it('is standard until one is chosen', () => {
    expect(savedTextSize()).toBe('standard');
  });

  it('is applied and remembered', () => {
    saveTextSize('larger');
    expect(onPage()).toBe('larger');
    expect(savedTextSize()).toBe('larger');
  });

  it('ignores a saved size it does not know', () => {
    localStorage.setItem('surmai-text-size', 'enormous');
    expect(savedTextSize()).toBe('standard');
  });

  it('still works when storage is blocked', () => {
    const blocked = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });

    applyTextSize(savedTextSize());
    expect(onPage()).toBe('standard');
    saveTextSize('large');
    expect(onPage()).toBe('large');
  });
});
