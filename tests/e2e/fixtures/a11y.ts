import type { Page } from '@playwright/test';

/**
 * Text and fields on the page with too little contrast, measured from the
 * colours the browser really uses. AA asks for 4.5:1 for text, 3:1 for large
 * text and for the edge of a field. A gradient counts as its first colour,
 * which is the lightest in this app.
 */
export const lowContrast = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    type Color = [number, number, number, number];
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    // Drawing a colour turns any way of writing it, color-mix() too, into numbers
    const read = (color: string): Color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: Color, below: Color): Color => {
      const mix = (i: 0 | 1 | 2) => top[i] * top[3] + below[i] * (1 - top[3]);
      return [mix(0), mix(1), mix(2), 1];
    };
    const luminance = (color: Color) => {
      const channel = (i: 0 | 1 | 2) => {
        const share = color[i] / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
    };
    const contrast = (a: Color, b: Color) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };
    const lineage = (element: Element) => {
      const all: Element[] = [];
      for (let at: Element | null = element; at; at = at.parentElement) all.push(at);
      return all;
    };
    const backgroundOf = (element: Element) => {
      const layers: Color[] = [];
      for (const at of lineage(element)) {
        const style = getComputedStyle(at);
        const gradient = style.backgroundImage.match(/(rgba?|color|oklab|oklch)\([^()]*\)/);
        const layer = read(gradient ? gradient[0] : style.backgroundColor);
        if (layer[3] > 0) layers.push(layer);
        if (layer[3] === 1) break;
      }
      return layers.reduceRight<Color>((below, layer) => over(layer, below), [255, 255, 255, 1]);
    };

    const faint = new Set<string>();
    const check = (element: Element, text: string, colour: string) => {
      const style = getComputedStyle(element);
      const { width, height } = element.getBoundingClientRect();
      // One pixel big is text for screen readers alone; what is disabled may be faint
      if (width < 2 || height < 2 || style.visibility === 'hidden') return;
      if (element.closest('[aria-hidden="true"], :disabled, [data-disabled], [aria-disabled="true"]')) return;
      const color = read(colour);
      color[3] *= lineage(element).reduce((opacity, at) => opacity * Number(getComputedStyle(at).opacity), 1);
      const background = backgroundOf(element);
      const size = Number.parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const ratio = contrast(over(color, background), background);
      if (ratio < (large ? 3 : 4.5) - 0.01) faint.add(`${ratio.toFixed(2)}: "${text.trim().slice(0, 40)}"`);
    };

    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const element = texts.currentNode.parentElement;
      const text = texts.currentNode.textContent || '';
      if (element && text.trim() && !element.closest('script, style')) {
        check(element, text, getComputedStyle(element).color);
      }
    }
    document.querySelectorAll<HTMLInputElement>('input[placeholder], textarea[placeholder]').forEach((field) => {
      if (!field.value) check(field, field.placeholder, getComputedStyle(field, '::placeholder').color);
    });
    document.querySelectorAll('input, textarea, button[aria-haspopup="dialog"]').forEach((field) => {
      const style = getComputedStyle(field);
      const { width } = field.getBoundingClientRect();
      const bordered = Number.parseFloat(style.borderTopWidth) > 0 && read(style.borderTopColor)[3] > 0;
      if (width < 2 || !bordered || style.opacity === '0' || field.matches(':disabled, :checked, :focus')) return;
      const around = backgroundOf(field.parentElement!);
      const ratio = contrast(over(read(style.borderTopColor), around), around);
      const name = field.getAttribute('aria-label') || (field as HTMLInputElement).labels?.[0]?.innerText || field.id;
      if (ratio < 2.99) faint.add(`${ratio.toFixed(2)}: the border of "${name}"`);
    });
    return [...faint];
  });

/** Controls on the page that a screen reader has no name for. */
export const namelessControls = async (page: Page) =>
  (await page.locator('body').ariaSnapshot())
    .split('\n')
    .map((line) => line.trim())
    .filter((line) =>
      /^- (button|link|textbox|searchbox|combobox|checkbox|radio|switch|tab|menuitem|spinbutton|slider)\b(?! ")/.test(
        line
      )
    );
