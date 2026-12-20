import { describe, expect, it } from 'vitest';

import { formatCost, getRandomColor } from '@src/components/trip/expenses/helper';

describe('getRandomColor', () => {
  it('uses the fixed colour for a known currency', () => {
    expect(getRandomColor('USD')).toBe('#4CAF50');
    expect(getRandomColor('EUR')).toBe('#2196F3');
  });

  it('derives a stable colour for anything else', () => {
    expect(getRandomColor('XYZ')).toBe(getRandomColor('XYZ'));
    expect(getRandomColor('XYZ')).toMatch(/^hsl\(\d+, 60%, 50%\)$/);
  });

  it('gives different currencies different colours', () => {
    expect(getRandomColor('AAA')).not.toBe(getRandomColor('BBB'));
  });
});

describe('formatCost', () => {
  it('formats an amount in its currency', () => {
    // the exact symbol placement depends on the runtime locale
    expect(formatCost({ value: 1234.5, currency: 'USD' })).toContain('1,234.5');
  });

  it('returns an empty string when there is no cost', () => {
    expect(formatCost(undefined)).toBe('');
  });
});
