import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { Activity, Place, Transportation } from '@src/types/trips';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values: Record<string, unknown> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (_match, name: string) => String(values[name])),
  }),
}));
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => ({ isMobile: false, offline: false }) }));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { timeFormat: '12' } }) }));

const { TripMapPanel } = await import('@src/components/trip/map/TripMapPanel.tsx');
const { buildTripMapData } = await import('@src/components/trip/map/tripMapData.ts');
const { buildRoute, buildTripStops } = await import('@src/components/trip/map/tripStops.ts');

const place = (name: string, latitude: string, longitude: string) => ({ id: name, name, latitude, longitude }) as Place;
const tampa = place('Tampa', '27.95', '-82.46');
const cozumel = place('Cozumel', '20.5', '-86.95');
const roatan = place('Roatán', '16.32', '-86.54');
const paris = place('Paris', '48.86', '2.35');

const cruise = {
  id: 'c1',
  type: 'cruise',
  origin: 'Tampa',
  destination: 'Tampa',
  departureTime: '2027-02-06T16:00:00',
  arrivalTime: '2027-02-13T07:00:00',
  metadata: {
    origin: tampa,
    destination: tampa,
    ship: 'Aurora',
    portCalls: [
      { place: cozumel, arrival: '2027-02-08T08:00:00Z', allAboard: '2027-02-08T17:00:00Z' },
      { place: roatan, arrival: '2027-02-10T09:00:00Z', allAboard: '2027-02-10T15:30:00Z' },
    ],
  },
} as unknown as Transportation;

const dive = {
  id: 'a1',
  name: 'Dive',
  startDate: '2027-02-10T10:00:00',
  metadata: { place: { ...roatan, id: 'reef', latitude: '16.33' } },
} as unknown as Activity;

const renderRoute = (destinations: Place[]) => {
  const data = buildTripMapData({ transportations: [cruise], activities: [dive] });
  const stops = buildTripStops(destinations, data.markers);
  render(
    <MantineProvider>
      <MemoryRouter>
        <TripMapPanel
          tripId="trip-1"
          stops={stops}
          route={buildRoute(stops, data.markers)}
          unplaced={data.unplaced}
          empty={false}
          onOpen={vi.fn()}
          onPickEntry={vi.fn()}
        />
      </MemoryRouter>
    </MantineProvider>
  );
};

const stopRow = (name: string) =>
  within(screen.getByTestId('trip-map-route')).getByText(name).closest('li') as HTMLElement;

describe('the route of a trip with a cruise', () => {
  it('gives the day and times of a port call instead of saying that nothing is planned', () => {
    renderRoute([tampa, cozumel, roatan]);

    expect(stopRow('Cozumel').textContent).toContain('Mon, Feb 8 · 8:00 AM – 5:00 PM');
    expect(stopRow('Cozumel').textContent).not.toContain('Nothing planned yet');
  });

  it('gives the port call and the activities planned there both', () => {
    renderRoute([tampa, cozumel, roatan]);

    expect(stopRow('Roatán').textContent).toContain('Wed, Feb 10 · 9:00 AM – 3:30 PM');
    expect(stopRow('Roatán').textContent).toContain('1 planned');
  });

  it('gives when the cruise sets sail from its embarkation port', () => {
    renderRoute([tampa, cozumel, roatan]);

    expect(stopRow('Tampa').textContent).toContain('Sat, Feb 6 · Departs 4:00 PM');
  });

  it('still says nothing is planned at a destination without a cruise', () => {
    renderRoute([paris, tampa, cozumel]);

    expect(stopRow('Paris').textContent).toContain('Nothing planned yet');
    expect(stopRow('Paris').textContent).not.toContain('·');
  });
});
