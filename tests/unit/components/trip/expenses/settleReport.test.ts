import { expect, it, vi } from 'vitest';

import type { Settlement } from '@src/components/trip/expenses/settle/useSettleUp.ts';

vi.mock('i18next', () => ({ default: { t: (_key: string, fallback: string) => fallback } }));

const { settlementCsv } = await import('@src/components/trip/expenses/settle/report.ts');

it('writes amounts as numbers, and no name as a formula', () => {
  const settlement = {
    nameOf: (id: string) => id,
    payments: [{ from: 'Grace "Amazing" Hopper', to: 'Ada', units: 1250 }],
    people: [{ id: 'Ada', name: 'Ada', share: 50, due: 1000, own: 0, paid: 2250, balance: 1250 }],
    lines: [
      { expense: { name: '=1+1', occurredOn: '2027-01-17 00:00:00.000Z' }, units: 2250, paidBy: 'Ada', ownSplit: false },
    ],
  } as unknown as Settlement;

  expect(settlementCsv(settlement, 100, 'EUR').split('\r\n')).toEqual([
    '"From","To","Amount","Currency"',
    '"Grace ""Amazing"" Hopper","Ada",12.5,"EUR"',
    '',
    '"Traveler","Share","Should pay","Paid","Balance","Currency"',
    '"Ada",50,10,22.5,12.5,"EUR"',
    '',
    '"Expense","Date","Paid by","Shared by","Amount","Currency"',
    `"'=1+1","2027-01-17","Ada","Everyone",22.5,"EUR"`,
  ]);
});
