import { describe, expect, it } from 'vitest';

import { addUpTo100, balances, currencyDigits, distribute, evenShares, payments } from '@src/lib/settleUp.ts';

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const evenly = ['ada', 'alan', 'grace'].map((id) => ({ id, weight: 1 }));

// The trip of the design: 2,196 to share, and a class only Ada and Grace took
const expenses = [
  { id: 'flights', units: 84000, paidBy: 'ada' },
  { id: 'hotel', units: 126000, paidBy: 'alan' },
  { id: 'dinner', units: 9600, paidBy: 'grace' },
  {
    id: 'class',
    units: 18000,
    paidBy: 'ada',
    splits: [
      { travellerId: 'ada', amount: 90 },
      { travellerId: 'grace', amount: 90 },
    ],
  },
];

describe('distribute', () => {
  it('always adds up, and gives what is left to those who lost most', () => {
    expect(distribute(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(distribute(100, [1, 2, 3])).toEqual([17, 33, 50]);
    expect(distribute(1, [0, 1])).toEqual([0, 1]);
    expect(distribute(100, [0, 0])).toEqual([0, 0]);
    for (const units of [1, 7, 9999, 240350]) {
      expect(sum(distribute(units, [33.33, 33.33, 33.34]))).toBe(units);
    }
  });
});

describe('shares', () => {
  it('are even and add up to 100', () => {
    expect(evenShares(3)).toEqual([33.34, 33.33, 33.33]);
    expect(evenShares(7)).toHaveLength(7);
    expect(addUpTo100(evenShares(7))).toBe(true);
  });

  it('may miss 100 by a rounding, not by more', () => {
    expect(addUpTo100([33.33, 33.33, 33.33])).toBe(true);
    expect(addUpTo100([33.3, 33.3, 33.3])).toBe(false);
    expect(addUpTo100([40, 40, 25])).toBe(false);
  });
});

describe('balances', () => {
  it('shares evenly, but for what was split by itself', () => {
    expect(balances(evenly, expenses)).toEqual([
      { id: 'ada', due: 82200, own: 9000, paid: 102000, balance: 19800 },
      { id: 'alan', due: 73200, own: 0, paid: 126000, balance: 52800 },
      { id: 'grace', due: 82200, own: 9000, paid: 9600, balance: -72600 },
    ]);
  });

  it('follows the percentages, and someone at 0% still has their own part', () => {
    const at = (...weights: number[]) =>
      balances(
        evenly.map(({ id }, index) => ({ id, weight: weights[index] })),
        expenses
      ).map(({ balance }) => balance);
    expect(at(40, 40, 20)).toEqual([5160, 38160, -43320]);
    expect(at(50, 50, 0)).toEqual([-16800, 16200, 600]);
  });

  it('goes by the proportions of a split that no longer matches the cost', () => {
    const [ada, alan] = balances(evenly, [
      {
        id: 'hotel',
        units: 30000,
        paidBy: 'ada',
        splits: [
          { travellerId: 'ada', amount: 50 },
          { travellerId: 'alan', amount: 100 },
        ],
      },
    ]);
    expect([ada.due, alan.due]).toEqual([10000, 20000]);
  });
});

describe('payments', () => {
  it('settle everything with few payments', () => {
    expect(payments(balances(evenly, expenses))).toEqual([
      { from: 'grace', to: 'alan', units: 52800 },
      { from: 'grace', to: 'ada', units: 19800 },
    ]);
    expect(payments([{ id: 'ada', balance: 0 }])).toEqual([]);
    expect(payments([])).toEqual([]);
  });

  it('leave nobody owing, whatever the balances', () => {
    const people = [713, -20, -905, 412, -200].map((balance, index) => ({ id: String(index), balance }));
    const found = payments(people);
    expect(found.length).toBeLessThan(people.length);
    for (const { id, balance } of people) {
      const got = sum(found.filter(({ to }) => to === id).map(({ units }) => units));
      const gave = sum(found.filter(({ from }) => from === id).map(({ units }) => units));
      expect(got - gave).toBe(balance);
    }
  });
});

describe('currencyDigits', () => {
  it('knows that yen has none, and takes two for what is no currency', () => {
    expect([currencyDigits('EUR'), currencyDigits('JPY'), currencyDigits('??')]).toEqual([2, 0, 2]);
  });
});
