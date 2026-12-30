import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TripEntries } from '@src/lib/agenda.ts';
import type { Transportation, Trip } from '@src/types/trips';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values: Record<string, unknown> = {}) =>
      fallback.replace(/{{\s*(\w+)\s*}}/g, (_match, name: string) => String(values[name])),
  }),
}));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { timeFormat: '24' } }) }));

const { TripNowCard } = await import('@src/components/home/TripNowCard.tsx');
const { buildAgenda } = await import('@src/lib/agenda.ts');

const trip = { id: 'trip-1', name: 'Caribbean', startDate: '2027-03-06', endDate: '2027-03-13' } as unknown as Trip;
const cruise = {
  id: 'c1',
  type: 'cruise',
  origin: 'Tampa',
  destination: 'Tampa',
  departureTime: '2027-03-06T16:00:00',
  arrivalTime: '2027-03-13T07:00:00',
  metadata: {
    ship: 'Aurora',
    portCalls: [
      { place: { id: 'p1', name: 'Cozumel' }, arrival: '2027-03-08T08:00:00Z', allAboard: '2027-03-08T16:30:00Z' },
    ],
  },
} as unknown as Transportation;

/** The card as it is on a day of the trip */
const renderOn = (day: string) => {
  vi.setSystemTime(new Date(`${day}T12:00:00`));
  const entries = { trip, transportations: [cruise], lodgings: [], activities: [] } as unknown as TripEntries;
  render(
    <MantineProvider>
      <MemoryRouter>
        <TripNowCard entries={entries} agenda={buildAgenda([entries])} />
      </MemoryRouter>
    </MantineProvider>
  );
};

describe('TripNowCard', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('shows the port of the day with its times, instead of saying nothing is planned', () => {
    renderOn('2027-03-08');

    expect(screen.getByText('In port: Cozumel')).toBeDefined();
    expect(screen.getByText('all aboard 16:30 · Aurora')).toBeDefined();
    expect(screen.getByText('08:00')).toBeDefined();
    expect(screen.queryByText('Nothing planned for this day.')).toBeNull();
  });

  it('still says nothing is planned on a day at sea', () => {
    renderOn('2027-03-09');

    expect(screen.getByText('Nothing planned for this day.')).toBeDefined();
    expect(screen.queryByText(/In port/)).toBeNull();
  });
});
