import { describe, expect, it } from 'vitest';

import { defaultCurrency, formatCost, getRandomColor } from '@src/components/trip/expenses/helper';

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
    expect(formatCost({ value: null, currency: 'USD' })).toBe('');
  });

  it('shows the plain number when there is no currency', () => {
    expect(formatCost({ value: 1234.5, currency: '' })).toBe('1,234.50');
    expect(formatCost({ value: 1234.5 })).toBe('1,234.50');
  });

  it('shows a currency that is not a code as it was written', () => {
    expect(formatCost({ value: 20, currency: 'US$' })).toBe('20.00 US$');
  });
});

describe('defaultCurrency', () => {
  it("is the budget's, then the user's, then US dollars", () => {
    expect(defaultCurrency({ budget: { currency: 'EUR' } }, { currencyCode: 'INR' })).toBe('EUR');
    expect(defaultCurrency({ budget: { currency: '' } }, { currencyCode: 'INR' })).toBe('INR');
    expect(defaultCurrency({}, { currencyCode: '' })).toBe('USD');
    expect(defaultCurrency(undefined, undefined)).toBe('USD');
  });
});
