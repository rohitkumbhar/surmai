import dayjs from 'dayjs';
import i18n from 'i18next';

import { balanceText, sharedBy } from '@src/components/trip/expenses/settle/report.ts';
import {
  downloadDocument,
  MUTED,
  RULE,
  sectionHeading,
  tripHeader,
} from '@src/components/trip/itinerary/pdfGenerator.ts';

import type { Settlement } from '@src/components/trip/expenses/settle/useSettleUp.ts';
import type { TravellerProfile, Trip } from '@src/types/trips.ts';
import type { Content, TableCell } from 'pdfmake/interfaces';

const t = (key: string, fallback: string, options?: Record<string, unknown>) =>
  i18n.t(key, fallback, options || {}) as string;

// The first columns take the room there is, and the last ones hold the amounts
const table = (headings: string[], amounts: number, rows: string[][]): Content => {
  const cells = (row: string[], heading = false): TableCell[] =>
    row.map((text, index) => ({
      text,
      alignment: index >= row.length - amounts ? 'right' : 'left',
      noWrap: index >= row.length - amounts,
      ...(heading ? { fontSize: 8, bold: true, color: MUTED } : {}),
    }));
  return {
    table: {
      widths: headings.map((_, index) => (index >= headings.length - amounts ? 'auto' : '*')),
      headerRows: 1,
      dontBreakRows: true,
      body: [cells(headings, true), ...rows.map((row) => cells(row))],
    },
    layout: {
      hLineWidth: (index: number, node: { table: { body: unknown[] } }) =>
        index === 0 || index === node.table.body.length ? 0 : 0.4,
      hLineColor: () => RULE,
      vLineWidth: () => 0,
      paddingLeft: (index: number) => (index === 0 ? 0 : 8),
      paddingRight: () => 0,
      paddingTop: () => 4,
      paddingBottom: () => 4,
    },
  } as Content;
};

const line = (text: string): Content => ({ text, color: MUTED, fontSize: 8.5, margin: [0, 6, 0, 0] });

/** Everything the report says, for those who share the costs but have no account. */
export const settlementContent = (
  trip: Trip,
  settlement: Settlement,
  currency: string,
  tripTravellers: TravellerProfile[]
): Content[] => {
  const { format, nameOf, payments, people, lines, unconverted, chosen } = settlement;
  const unsaved = lines.some(({ expense }) => !expense.paidBy && chosen[expense.id]);
  return [
    ...tripHeader({ ...trip, description: '', participants: undefined }, t('settle_up', 'Settle up'), tripTravellers),
    ...sectionHeading(t('settle_who_pays', 'Who pays whom')),
    payments.length > 0
      ? table(
          [t('settle_from', 'From'), t('settle_to', 'To'), t('amount', 'Amount')],
          1,
          payments.map(({ from, to, units }) => [nameOf(from), nameOf(to), format(units)])
        )
      : { text: t('settle_nobody_owes', 'Nobody owes anything') },
    ...sectionHeading(t('trip_travellers', 'Travelers')),
    table(
      [
        t('settle_traveller', 'Traveler'),
        t('settle_share', 'Share'),
        t('settle_should_pay', 'Should pay'),
        t('settle_paid', 'Paid'),
        t('settle_balance', 'Balance'),
      ],
      4,
      people.map(({ name, share, due, paid, balance }) => [
        name,
        `${share}%`,
        format(due),
        format(paid),
        balanceText(balance, format),
      ])
    ),
    ...sectionHeading(t('expenses', 'Expenses')),
    table(
      [t('expense', 'Expense'), t('paid_by', 'Paid by'), t('settle_shared_by', 'Shared by'), t('amount', 'Amount')],
      1,
      lines.map((each) => [
        each.expense.name,
        each.paidBy
          ? `${nameOf(each.paidBy)}${each.expense.paidBy ? '' : ' *'}`
          : t('settle_not_recorded', 'Not recorded'),
        sharedBy(each, settlement),
        format(each.units),
      ])
    ),
    ...(unsaved ? [line(`* ${t('settle_payer_not_saved', 'Chosen for this report, not saved in the trip')}`)] : []),
    ...(unconverted.length > 0
      ? [
          line(
            t('settle_no_rate', 'Left out, because their amount in {{currency}} is not known: {{names}}', {
              currency,
              names: unconverted.map((expense) => expense.name).join(', '),
            })
          ),
        ]
      : []),
    line(t('settle_made_on', 'Amounts in {{currency}}, as of {{date}}', { currency, date: dayjs().format('LL') })),
  ];
};

export const downloadSettlementPdf = (
  trip: Trip,
  settlement: Settlement,
  currency: string,
  tripTravellers: TravellerProfile[]
) =>
  downloadDocument(
    trip,
    t('settle_up', 'Settle up'),
    settlementContent(trip, settlement, currency, tripTravellers)
  );
