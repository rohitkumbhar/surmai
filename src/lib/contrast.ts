/** The contrast between two hex colours, from 1 to 21, as WCAG counts it. */
export const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const channels = (hex: string) => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((value) => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Mixes black into a colour: 0 leaves it, 1 is black. */
export const darken = (hex: string, share: number) =>
  `#${channels(hex)
    .map((value) =>
      Math.round(value * (1 - share))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;

/**
 * The first of a palette's darker shades with enough contrast against white,
 * for text in that colour and for white text on it. Some palettes are light all
 * the way through; theirs is made darker until it is enough.
 */
export const readableShade = (palette: readonly string[], ratio: number) => {
  const shade = palette.slice(7).find((color) => contrast(color, '#ffffff') >= ratio);
  if (shade) return shade;
  let color = palette[9];
  for (let share = 0.02; contrast(color, '#ffffff') < ratio; share += 0.02) color = darken(palette[9], share);
  return color;
};
