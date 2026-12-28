import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { addUpTo100, balances, currencyDigits, evenShares, payments } from '@src/lib/settleUp.ts';

import type { ConvertedExpense, TravellerProfile, Trip } from '@src/types/trips.ts';

export type SettleLine = {
  expense: ConvertedExpense;
  /** Its cost in the smallest unit of the report's currency */
  units: number;
  /** Saved with the expense, or chosen in the report and not saved yet */
  paidBy?: string;
  ownSplit: boolean;
};

/**
 * What the travelers of a trip owe each other. It is worked out here, from
 * the expenses as they are: only the payers someone chooses to save change
 * the trip.
 */
export const useSettleUp = ({
  trip,
  expenses,
  currency,
  tripTravellers,
}: {
  trip: Trip;
  expenses: ConvertedExpense[];
  currency: string;
  tripTravellers: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [evenly, setEvenly] = useState(true);
  const [shares, setShares] = useState<Record<string, number>>({});
  // Whose share was typed, the latest last
  const [typed, setTyped] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const scale = 10 ** currencyDigits(currency);
  const format = (units: number) => formatCost({ value: units / scale, currency });

  const lines: SettleLine[] = [];
  const unconverted: ConvertedExpense[] = [];
  for (const expense of expenses) {
    const { cost, convertedCost, splits = [] } = expense;
    if (!cost?.value) continue;
    const known = convertedCost || (!cost.currency || cost.currency === currency ? cost : undefined);
    if (!known) {
      unconverted.push(expense);
      continue;
    }
    lines.push({
      expense,
      units: Math.round(known.value * scale),
      paidBy: expense.paidBy || chosen[expense.id],
      ownSplit: (splits || []).some((split) => split.amount > 0),
    });
  }
  const counted = lines.flatMap((line) => (line.paidBy ? [{ ...line, paidBy: line.paidBy }] : []));

  // Everyone on the trip, and anyone else who paid or has a part in something
  const onTrip = trip.travellers || [];
  const ids = [
    ...new Set([
      ...onTrip,
      ...counted.flatMap(({ paidBy, expense, ownSplit }) => [
        paidBy,
        ...(ownSplit ? (expense.splits || []).map((split) => split.travellerId) : []),
      ]),
    ]),
  ];
  const unknown = ids.filter((id) => !tripTravellers.some((traveller) => traveller.id === id));
  const nameOf = (id: string) => {
    const other = t('list_other_traveller', 'Another traveler');
    return (
      tripTravellers.find((traveller) => traveller.id === id)?.legalName ||
      (unknown.length > 1 ? `${other} ${unknown.indexOf(id) + 1}` : other)
    );
  };

  const even = evenShares(onTrip.length);
  const shareOf = (id: string) => {
    const evenShare = onTrip.includes(id) ? even[onTrip.indexOf(id)] : 0;
    return evenly ? evenShare : (shares[id] ?? evenShare);
  };
  const total = ids.reduce((sum, id) => sum + shareOf(id), 0);
  const complete = evenly || addUpTo100(ids.map(shareOf));

  // The last share nobody typed, or else the one typed longest ago, can take the rest
  const untyped = onTrip.filter((id) => !typed.includes(id));
  const taker = untyped.length === 1 ? untyped[0] : untyped.length === 0 ? typed[0] : undefined;
  const rest = taker ? Math.round((100 - (total - shareOf(taker))) * 100) / 100 : 0;
  const suggestion = !complete && taker && rest >= 0 && rest <= 100 ? { id: taker, share: rest } : undefined;

  const settled = balances(
    ids.map((id) => ({ id, weight: evenly ? Number(onTrip.includes(id)) : shareOf(id) })),
    counted.map(({ expense, units, paidBy, ownSplit }) => ({
      id: expense.id,
      units,
      paidBy,
      splits: ownSplit ? expense.splits : undefined,
    }))
  );

  return {
    format,
    nameOf,
    evenly,
    setEvenly,
    people: settled.map((balance) => ({ ...balance, name: nameOf(balance.id), share: evenly ? Math.round(shareOf(balance.id) * 10) / 10 : shareOf(balance.id) })),
    totalShare: Math.round(total * 100) / 100,
    /** Whether the shares add up, without which nobody owes anything yet */
    complete,
    suggestion,
    setShare: (id: string, share: number) => {
      setShares((current) => ({ ...current, [id]: share }));
      setTyped((current) => [...current.filter((other) => other !== id), id]);
    },
    takeRest: () => {
      if (suggestion) setShares((current) => ({ ...current, [suggestion.id]: suggestion.share }));
    },
    payments: complete ? payments(settled) : [],
    lines,
    unconverted,
    spent: lines.reduce((sum, line) => sum + line.units, 0),
    /** Without a payer in the trip, the largest first */
    missing: lines.filter(({ expense }) => !expense.paidBy).sort((a, b) => b.units - a.units),
    chosen,
    setChosen,
  };
};

export type Settlement = ReturnType<typeof useSettleUp>;
