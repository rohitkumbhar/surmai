import { type Cost } from '@src/types/trips';

// Converting expenses between currencies and totalling them is done by the
// server (backend/expenses); see useTripExpenses.

const currencyColors = new Map([
  ['USD', '#4CAF50'], // Green - US Dollar
  ['EUR', '#2196F3'], // Blue - Euro
  ['GBP', '#9C27B0'], // Purple - British Pound
  ['JPY', '#FFC107'], // Amber - Japanese Yen
  ['AUD', '#FF9800'], // Orange - Australian Dollar
  ['CAD', '#00BCD4'], // Cyan - Canadian Dollar
  ['CHF', '#8BC34A'], // Light Green - Swiss Franc
  ['CNY', '#F44336'], // Red - Chinese Yuan
  ['INR', '#3F51B5'], // Indigo - Indian Rupee
  ['SGD', '#009688'], // Teal - Singapore Dollar
  ['NZD', '#FF5722'], // Deep Orange - New Zealand Dollar
  ['SEK', '#795548'], // Brown - Swedish Krona
  ['NOK', '#607D8B'], // Blue Grey - Norwegian Krone
  ['KRW', '#E91E63'], // Pink - South Korean Won
  ['ZAR', '#CDDC39'], // Lime - South African Rand
]);

export const getRandomColor = (code: string) => {
  if (currencyColors.get(code)) {
    return currencyColors.get(code);
  }

  // Simple hash of string → integer
  let hash = 0;
  for (let i = 0; i < code.length; i++) {
    hash = code.charCodeAt(i) + ((hash << 5) - hash);
  }

  // Map hash to hue (0–360)
  const hue = Math.abs(hash) % 360;

  // Fixed saturation & lightness for consistent appearance
  const saturation = 60; // 0–100%
  const lightness = 50; // 0–100%

  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
};

export const formatCost = (cost: Cost | undefined) => {
  return cost ? cost.value.toLocaleString(undefined, { style: "currency", currency: cost.currency }) : "";
}