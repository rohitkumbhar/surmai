/*
  Who owes whom for a trip. Amounts are whole numbers of the currency's
  smallest unit, such as cents, so that what is shared always adds up to
  exactly what was spent.
*/

export type SettledExpense = {
  id: string;
  /** What it cost, in the smallest unit of the currency it is settled in */
  units: number;
  paidBy: string;
  /** How it is split, when it was split by itself: only the proportions count */
  splits?: { travellerId: string; amount: number }[];
};

export type Balance = {
  id: string;
  /** Their part of everything */
  due: number;
  /** The part of that which comes from expenses with a split of their own */
  own: number;
  paid: number;
  /** What they get back, or owe when it is below zero */
  balance: number;
};

export type Payment = { from: string; to: string; units: number };

/** How many digits the currency has after the point: 2 for most, none for yen. */
export const currencyDigits = (currency: string): number => {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
};

/**
 * Divides a whole number in proportion to the weights. What is left after
 * rounding down goes, one each, to those who lost most by it.
 */
export const distribute = (units: number, weights: number[]): number[] => {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (units * weight) / total);
  const parts = exact.map(Math.floor);
  const left = units - parts.reduce((sum, part) => sum + part, 0);
  exact
    .map((value, index) => ({ index, lost: value - parts[index] }))
    .sort((a, b) => b.lost - a.lost || a.index - b.index)
    .slice(0, left)
    .forEach(({ index }) => (parts[index] += 1));
  return parts;
};

/** Percentages with two digits that are as even as they can be and add up to 100. */
export const evenShares = (count: number): number[] => distribute(10000, Array(count).fill(1)).map((part) => part / 100);

const SHARES_TOLERANCE = 0.05;

/** Whether percentages add up to 100, where three times 33.33 is close enough. */
export const addUpTo100 = (shares: number[]) =>
  Math.abs(shares.reduce((sum, share) => sum + share, 0) - 100) < SHARES_TOLERANCE;

/**
 * What everyone should pay, paid, and gets back or owes. An expense that was
 * split by itself keeps that split; the weights share out all the others.
 */
export const balances = (people: { id: string; weight: number }[], expenses: SettledExpense[]): Balance[] => {
  const own = new Map<string, number>();
  const paid = new Map<string, number>();
  const add = (to: Map<string, number>, id: string, units: number) => to.set(id, (to.get(id) || 0) + units);

  let shared = 0;
  for (const { units, paidBy, splits = [] } of expenses) {
    add(paid, paidBy, units);
    const weights = splits.map((split) => Math.max(split.amount, 0));
    if (weights.some((weight) => weight > 0)) {
      distribute(units, weights).forEach((part, index) => add(own, splits[index].travellerId, part));
    } else {
      shared += units;
    }
  }

  const parts = distribute(
    shared,
    people.map((person) => person.weight)
  );
  return people.map(({ id }, index) => {
    const due = parts[index] + (own.get(id) || 0);
    return { id, due, own: own.get(id) || 0, paid: paid.get(id) || 0, balance: (paid.get(id) || 0) - due };
  });
};

/** The payments that settle the balances: at most one fewer than there are people. */
export const payments = (settled: Pick<Balance, 'id' | 'balance'>[]): Payment[] => {
  const left = settled.map(({ id, balance }) => ({ id, balance }));
  const found: Payment[] = [];
  while (left.length > 0) {
    left.sort((a, b) => a.balance - b.balance);
    const debtor = left[0];
    const creditor = left[left.length - 1];
    const units = Math.min(-debtor.balance, creditor.balance);
    if (units <= 0) break;
    found.push({ from: debtor.id, to: creditor.id, units });
    debtor.balance += units;
    creditor.balance -= units;
  }
  return found;
};
