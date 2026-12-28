import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient';

import type { ConvertedExpense, TravellerProfile, Trip } from '@src/types/trips';

vi.mock('@src/lib/api', () => ({ updateExpense: vi.fn() }));
vi.mock('@src/lib/notifications.tsx', () => ({ showSaveErrorNotification: vi.fn(), showErrorNotification: vi.fn() }));
vi.mock('@mantine/modals', () => ({ openConfirmModal: vi.fn() }));

const fill = (_key: string, fallback: string, vars: Record<string, unknown> = {}) =>
  fallback.replace(/{{\s*(\w+)\s*}}/g, (_m, name: string) => String(vars[name] ?? ''));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: fill }) }));
vi.mock('i18next', () => ({ default: { t: fill, language: 'en-US' } }));

const api = await import('@src/lib/api');
const { openConfirmModal } = await import('@mantine/modals');
const { SettleUpModal } = await import('@src/components/trip/expenses/settle/SettleUpModal.tsx');

const travellers = [
  { id: 'ada', legalName: 'Ada Lovelace' },
  { id: 'alan', legalName: 'Alan Turing' },
  { id: 'grace', legalName: 'Grace Hopper' },
] as unknown as TravellerProfile[];
const trip = { id: 't1', name: 'Lisbon', canUpdate: true, travellers: ['ada', 'alan', 'grace'] } as unknown as Trip;

const expense = (id: string, value: number, fields: Partial<ConvertedExpense> = {}) =>
  ({ id, name: id, trip: 't1', cost: { value, currency: 'EUR' }, ...fields }) as ConvertedExpense;

const expenses = [
  expense('Flights', 840, { paidBy: 'ada' }),
  // Converted by the server
  expense('Hotel', 1400, { paidBy: 'alan', cost: { value: 1400, currency: 'USD' }, convertedCost: { value: 1260, currency: 'EUR' } }),
  expense('Dinner', 96, { paidBy: 'grace' }),
  expense('Class', 180, {
    paidBy: 'ada',
    splits: [
      { travellerId: 'ada', amount: 90 },
      { travellerId: 'grace', amount: 90 },
    ],
  }),
];

const show = (props: Partial<Parameters<typeof SettleUpModal>[0]> = {}) => {
  const onClose = vi.fn();
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <SettleUpModal
          opened
          onClose={onClose}
          trip={trip}
          expenses={expenses}
          currency="EUR"
          tripTravellers={travellers}
          isMobile={false}
          {...props}
        />
      </QueryClientProvider>
    </MantineProvider>
  );
  return onClose;
};

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const payments = () => within(screen.getByRole('heading', { name: 'Who pays whom' }).parentElement!);
const share = (name: string) => screen.getByRole('textbox', { name: `Share of ${name}` });
const setShare = async (name: string, value: string) => {
  await userEvent.clear(share(name));
  await userEvent.type(share(name), value);
};
const pick = async (label: string, person: string) => {
  const field = screen.getByRole('combobox', { name: label });
  await userEvent.click(field);
  // The lists of the other fields are in the page as well
  await waitFor(() => expect(document.getElementById(field.getAttribute('aria-controls') || '')).not.toBeNull());
  const list = document.getElementById(field.getAttribute('aria-controls')!)!;
  await userEvent.click(within(list).getByRole('option', { name: person, hidden: true }));
};

describe('SettleUpModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.updateExpense).mockResolvedValue(undefined as never);
  });

  it('shares evenly at first, and says who pays whom', () => {
    show();
    expect(payments().getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Grace Hopper pays Alan Turing€528.00',
      'Grace Hopper pays Ada Lovelace€198.00',
    ]);
    expect(row('Ada Lovelace').textContent).toContain('gets back €198.00');
    expect(row('Grace Hopper').textContent).toContain('incl. €90.00 split separately');
    expect(row('Alan Turing').textContent).not.toContain('separately');
  });

  it('offers the rest to the last share that was not typed', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'Percentages' }));
    await setShare('Ada Lovelace', '40');
    expect(screen.queryByRole('button', { name: /remaining/ })).toBeNull();
    await setShare('Alan Turing', '40');

    expect(payments().queryAllByRole('listitem')).toHaveLength(0);
    expect(payments().getByText(/They need to be 100%/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download PDF' }).hasAttribute('disabled')).toBe(true);

    await userEvent.click(within(row('Grace Hopper')).getByRole('button', { name: 'Use the remaining 20%' }));
    expect(payments().getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Grace Hopper pays Alan Turing€381.60',
      'Grace Hopper pays Ada Lovelace€51.60',
    ]);
    expect(screen.queryByRole('button', { name: /remaining/ })).toBeNull();
  });

  it('counts a payer at once, and saves only on request', async () => {
    show({ expenses: [...expenses, expense('Taxi', 30), expense('Car', 144)] });
    expect(screen.getByText(/2 expenses have no payer \(€174.00\)/)).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Choose payers' }));

    // The largest first
    const list = within(screen.getByRole('region', { name: 'Choose payers' }));
    expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Car'),
      expect.stringContaining('Taxi'),
    ]);
    await pick('Who paid for Car?', 'Alan Turing');
    expect(row('Alan Turing').textContent).toContain('€1,404.00');
    expect(api.updateExpense).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Save 1 payers' }));
    await waitFor(() => expect(api.updateExpense).toHaveBeenCalledTimes(1));
    expect(api.updateExpense).toHaveBeenCalledWith('Car', { paidBy: 'alan' }, 't1');
  });

  it('keeps the payers that could not be saved', async () => {
    vi.mocked(api.updateExpense).mockImplementation(async (id) => {
      if (id === 'Car') throw new Error('no');
      return undefined as never;
    });
    show({ expenses: [...expenses, expense('Taxi', 30), expense('Car', 144)] });
    await userEvent.click(screen.getByRole('button', { name: 'Choose payers' }));
    await pick('Set the other 2 to', 'Grace Hopper');
    await userEvent.click(screen.getByRole('button', { name: 'Save 2 payers' }));

    await waitFor(() => expect(api.updateExpense).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Save 1 payers' })).toBeDefined();
  });

  it('asks about payers that are not saved when it is closed', async () => {
    const onClose = show({ expenses: [...expenses, expense('Taxi', 30)] });
    await userEvent.click(screen.getByRole('button', { name: 'Choose payers' }));
    await pick('Who paid for Taxi?', 'Ada Lovelace');
    await userEvent.keyboard('{Escape}{Escape}');
    await waitFor(() => expect(openConfirmModal).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('lets someone who cannot change the trip try payers, but not save them', async () => {
    show({ trip: { ...trip, canUpdate: false }, expenses: [...expenses, expense('Taxi', 30)] });
    await userEvent.click(screen.getByRole('button', { name: 'Choose payers' }));
    await pick('Who paid for Taxi?', 'Ada Lovelace');
    expect(screen.getByText('Every expense has a payer now')).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('names what it cannot convert, and people it may not name', () => {
    show({
      expenses: [...expenses, expense('Tuk-tuk', 500, { paidBy: 'ada', cost: { value: 500, currency: 'THB' } })],
      tripTravellers: travellers.slice(0, 2),
    });
    expect(screen.getByText(/not known: Tuk-tuk/)).toBeDefined();
    expect(row('Another traveler').textContent).toContain('owes €726.00');
  });
});
