import { DEFAULT_THEME } from '@mantine/core';
import { describe, expect, it } from 'vitest';

import { availableColors, buildTheme, paletteRoles } from '@src/app/theme';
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

// Remove port is a subtle red button. In light mode it takes red 9 (Transportation.module.css), as Mantine's own
// shade follows the theme's and is too faint; in dark mode Mantine's own reads well
describe.each(Object.entries(availableColors))('the subtle red of Remove port with the %s theme', (_name, palette) => {
  const { red } = DEFAULT_THEME.colors;
  const dark = buildTheme().colors!.dark!;
  const { filled } = paletteRoles(palette);
  /** A color laid over another at an opacity, as Mantine's hover tints are */
  const over = (color: string, opacity: number, background: string) => {
    const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
    const mixed = [0, 1, 2].map((i) => Math.round(channel(color, i) * opacity + channel(background, i) * (1 - opacity)));
    return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  };

  it('reads on white and on its hover tint in light mode', () => {
    expect(contrast(red[9], '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(red[9], over(red[filled], 0.12, '#ffffff'))).toBeGreaterThanOrEqual(4.5);
  });

  it('reads on the cards and on its hover tint in dark mode', () => {
    const text = red[Math.max(filled - 5, 0)];
    expect(contrast(text, dark[7])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, over(red[Math.max(0, filled - 2)], 0.2, dark[7]))).toBeGreaterThanOrEqual(4.5);
  });
});
