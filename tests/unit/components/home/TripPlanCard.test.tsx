import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { TripEntries } from '@src/lib/agenda.ts';
import type { Lodging, Transportation, Trip } from '@src/types/trips';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values: Record<string, unknown> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (_match, name: string) => String(values[name])),
  }),
}));
vi.mock('@src/app/useSurmaiContext.ts', () => ({
  useSurmaiContext: () => ({ isMobile: false, offline: false, placesExplorerEnabled: false }),
}));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { currencyCode: 'USD' } }) }));

const { TripPlanCard } = await import('@src/components/home/TripPlanCard.tsx');

// Seven nights, from March 6 to March 13
const trip = { id: 'trip-1', name: 'Caribbean', startDate: '2027-03-06', endDate: '2027-03-13' } as unknown as Trip;

const journey = (type: string, departureTime: string, arrivalTime: string) =>
  ({ id: type, type, origin: 'Tampa', destination: 'Tampa', departureTime, arrivalTime, metadata: {} }) as unknown as Transportation;

const renderCard = (transportations: Transportation[], lodgings: Lodging[] = []) => {
  const entries = { trip, transportations, lodgings, activities: [] } as unknown as TripEntries;
  render(
    <MantineProvider>
      <MemoryRouter>
        <TripPlanCard trip={trip} entries={entries} hasOwnProfile={false} refetch={vi.fn()} />
      </MemoryRouter>
    </MantineProvider>
  );
};

/** The bar under the lodging tile: one mark per night, filled when it is covered */
const coveredMarks = () => document.querySelectorAll('[data-covered]').length;
/** Whether the lodging tile, found by its status, is marked done */
const lodgingDone = (status: string) =>
  /_done_/.test(screen.getByText(status).closest('div')?.previousElementSibling?.className || '');

describe('TripPlanCard', () => {
  it('counts the nights aboard a cruise as covered, for the number, the bar and the done state', () => {
    renderCard([journey('cruise', '2027-03-06T16:00:00', '2027-03-13T07:00:00')]);

    expect(screen.getByText('7 of 7 nights covered')).toBeDefined();
    expect(coveredMarks()).toBe(7);
    expect(lodgingDone('7 of 7 nights covered')).toBe(true);
  });

  it('counts only the nights the cruise is aboard, with lodging for the rest', () => {
    const hotel = { id: 'l1', name: 'Hotel', startDate: '2027-03-06T15:00:00', endDate: '2027-03-08T11:00:00' };
    renderCard([journey('cruise', '2027-03-08T16:00:00', '2027-03-12T07:00:00')], [hotel as unknown as Lodging]);

    // Hotel for the 6th and 7th, the ship from the 8th to the 11th, nothing for the 12th
    expect(screen.getByText('6 of 7 nights covered')).toBeDefined();
    expect(coveredMarks()).toBe(6);
    expect(lodgingDone('6 of 7 nights covered')).toBe(false);
  });

  it('counts other journeys as before, even overnight ones', () => {
    renderCard([journey('boat', '2027-03-06T16:00:00', '2027-03-13T07:00:00')]);

    expect(screen.getByText('0 of 7 nights covered')).toBeDefined();
    expect(coveredMarks()).toBe(0);
    expect(lodgingDone('0 of 7 nights covered')).toBe(false);
  });
});
