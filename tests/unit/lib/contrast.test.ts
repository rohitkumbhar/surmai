import { describe, expect, it } from 'vitest';

import { availableColors, paletteRoles } from '@src/app/theme';
import { contrast, readableShade } from '@src/lib/contrast';

describe('contrast', () => {
  it('counts as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('makes a palette darker when none of its shades is dark enough', () => {
    const pale = Array.from({ length: 10 }, () => '#66ddcc');
    expect(contrast(readableShade(pale, 5.5), '#ffffff')).toBeGreaterThanOrEqual(5.5);
  });
});

// Anyone can add a palette for fun: this is what keeps its text readable
describe.each(Object.entries(availableColors))('the %s theme', (_name, palette) => {
  const { strong, surface, deep, filled } = paletteRoles(palette);

  it('has readable links, and white text on its gradients', () => {
    expect(palette).toHaveLength(10);
    expect(contrast(strong, '#ffffff')).toBeGreaterThanOrEqual(5.5);
    expect(contrast(surface, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(deep, '#ffffff')).toBeGreaterThan(contrast(surface, '#ffffff'));
  });

  it('has readable filled buttons, with white or with dark text', () => {
    const best = Math.max(contrast(palette[filled], '#ffffff'), contrast(palette[filled], '#1d2330'));
    expect(best).toBeGreaterThanOrEqual(4.5);
  });
});
