import i18n from 'i18next';

import type { Settlement } from '@src/components/trip/expenses/settle/useSettleUp.ts';

const t = (key: string, fallback: string, options?: Record<string, unknown>) =>
  i18n.t(key, fallback, options || {}) as string;

/** What someone gets back or owes, in words. */
export const balanceText = (balance: number, format: (units: number) => string) => {
  if (balance === 0) return t('settle_settled', 'Settled');
  return balance > 0
    ? t('settle_gets_back', 'gets back {{amount}}', { amount: format(balance) })
    : t('settle_owes', 'owes {{amount}}', { amount: format(-balance) });
};

/** Who shares an expense: everyone by the shares of the report, or those in its own split. */
export const sharedBy = (line: Settlement['lines'][number], settlement: Settlement) => {
  if (!line.paidBy) return t('settle_left_out', 'Left out');
  if (line.ownSplit) {
    return (line.expense.splits || [])
      .filter((split) => split.amount > 0)
      .map((split) => settlement.nameOf(split.travellerId))
      .join(', ');
  }
  return t('settle_everyone', 'Everyone');
};

// A spreadsheet runs a text that starts like a formula, and anyone on the trip can name an expense
const cell = (value: string | number) => {
  if (typeof value === 'number') return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
};

/** The report as three small tables: the payments, the travelers and the expenses. */
export const settlementCsv = (settlement: Settlement, scale: number, currency: string) => {
  const amount = (units: number) => units / scale;
  const rows: (string | number)[][] = [
    [t('settle_from', 'From'), t('settle_to', 'To'), t('amount_value', 'Amount'), t('amount_currency', 'Currency')],
    ...settlement.payments.map(({ from, to, units }) => [
      settlement.nameOf(from),
      settlement.nameOf(to),
      amount(units),
      currency,
    ]),
    [],
    [
      t('settle_traveller', 'Traveler'),
      t('settle_share', 'Share'),
      t('settle_should_pay', 'Should pay'),
      t('settle_paid', 'Paid'),
      t('settle_balance', 'Balance'),
      t('amount_currency', 'Currency'),
    ],
    ...settlement.people.map(({ name, share, due, paid, balance }) => [
      name,
      share,
      amount(due),
      amount(paid),
      amount(balance),
      currency,
    ]),
    [],
    [
      t('expense', 'Expense'),
      t('date', 'Date'),
      t('paid_by', 'Paid by'),
      t('settle_shared_by', 'Shared by'),
      t('amount_value', 'Amount'),
      t('amount_currency', 'Currency'),
    ],
    ...settlement.lines.map((line) => [
      line.expense.name,
      String(line.expense.occurredOn || '').slice(0, 10),
      line.paidBy ? settlement.nameOf(line.paidBy) : '',
      sharedBy(line, settlement),
      amount(line.units),
      currency,
    ]),
  ];
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
};

export const downloadSettlementCsv = (tripName: string, csv: string) => {
  // The mark tells Excel that the names are UTF-8
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `trip-${tripName}-settle-up.csv`;
  link.click();
  URL.revokeObjectURL(url);
};
