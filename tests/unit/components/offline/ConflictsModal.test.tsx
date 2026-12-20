import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient';

import type { Conflict } from '@src/lib/offline/outbox.ts';

let conflicts: Conflict[] = [];
vi.mock('@src/lib/offline/outbox.ts', () => ({
  useOutbox: () => ({ outbox: [], conflicts }),
}));

const keepMine = vi.fn();
const keepTheirs = vi.fn();
const tryAgain = vi.fn();
vi.mock('@src/lib/offline/upload.ts', () => ({
  keepMine: (...args: unknown[]) => keepMine(...args),
  keepTheirs: (...args: unknown[]) => keepTheirs(...args),
  tryAgain: (...args: unknown[]) => tryAgain(...args),
}));

vi.mock('@src/app/useSurmaiContext.ts', () => ({
  useSurmaiContext: () => ({ isMobile: false }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, vars?: Record<string, unknown>) =>
      vars ? fallback.replace(/{{(\w+)}}/g, (_m: string, name: string) => String(vars[name] ?? '')) : fallback,
  }),
}));

const { ConflictsModal } = await import('@src/components/offline/ConflictsModal.tsx');

const renderModal = () =>
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <ConflictsModal opened={true} onClose={vi.fn()} />
      </QueryClientProvider>
    </MantineProvider>
  );

const rejectedCreate = (overrides: Partial<Conflict> = {}): Conflict => ({
  id: 'c1',
  status: 'rejected',
  reason: 'trip-gone',
  fields: [],
  change: {
    id: 'c1',
    tripId: 't1',
    collection: 'trip_expenses',
    recordId: 'e1',
    action: 'create',
    data: { name: 'Street food', cost: { value: 12, currency: 'EUR' } },
    createdAt: 1,
  },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  conflicts = [];
});

it('shows what a change the server did not accept contained, and can send it again', async () => {
  conflicts = [rejectedCreate()];
  renderModal();

  expect(await screen.findByText(/You can no longer edit this trip/)).toBeInTheDocument();
  expect(screen.getAllByText('Street food').length).toBeGreaterThan(0);
  expect(screen.getByText('12 EUR')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(tryAgain).toHaveBeenCalledWith(conflicts[0]);
  expect(keepTheirs).not.toHaveBeenCalled();
});

it('says why the server refused a change, and can still discard it', async () => {
  conflicts = [rejectedCreate({ reason: 'refused', message: 'name: cannot be blank' })];
  renderModal();

  expect(await screen.findByText('Your server did not accept this change: name: cannot be blank')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Discard my change' }));
  expect(keepTheirs).toHaveBeenCalledWith(conflicts[0]);
});

it('says that notes conflict as a whole', async () => {
  conflicts = [
    {
      id: 'c2',
      status: 'conflict',
      fields: [{ field: 'notes', old: 'a', mine: 'b', theirs: 'c' }],
      change: {
        id: 'c2',
        tripId: 't1',
        collection: 'trips',
        recordId: 't1',
        action: 'update',
        fields: { notes: { old: 'a', new: 'b' } },
        createdAt: 1,
      },
    },
  ];
  renderModal();

  expect(await screen.findByText(/compared as a whole/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Keep mine' })).toBeInTheDocument();
});
