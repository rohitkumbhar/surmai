import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { Transportation, Trip } from '@src/types/trips';
import type { ReactElement } from 'react';

vi.mock('@src/lib/api', () => ({
  getAirTrailStatus: vi.fn(),
  connectAirTrail: vi.fn(),
  disconnectAirTrail: vi.fn(),
  listAirTrailFlights: vi.fn(),
  addFlightToAirTrail: vi.fn(),
  listAirTrailLinks: vi.fn(),
  linkAirTrailFlight: vi.fn(),
  unlinkAirTrailFlight: vi.fn(),
  getFlightStatus: vi.fn(),
  saveTransportation: vi.fn(),
  searchAirports: vi.fn(),
  searchAirlines: vi.fn(),
  getFlightRoute: vi.fn(),
}));

vi.mock('@src/lib/notifications.tsx', () => ({
  showErrorNotification: vi.fn(),
  showSaveSuccessNotification: vi.fn(),
}));

const context = { airtrailEnabled: true, offline: false, isMobile: false };
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => context }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const api = await import('@src/lib/api');
const notifications = await import('@src/lib/notifications.tsx');
const { FlightForm } = await import('@src/components/trip/transportation/FlightForm.tsx');
const { AirTrailFlightLine } = await import('@src/components/airtrail/AirTrailFlightLine.tsx');
const { AirTrailAccount } = await import('@src/components/airtrail/AirTrailAccount.tsx');

// As the app has a trip that starts on 6 August in Berlin: the day, and its first moment as an instant
const trip = {
  id: 'trip-1',
  canUpdate: true,
  startDay: '2026-08-06 00:00:00.000Z',
  startDate: '2026-08-05T22:00:00.000Z',
} as unknown as Trip;

const render_ = (ui: ReactElement) => {
  const Wrapper = withQueryClient();
  return render(
    <MantineProvider>
      <Wrapper>{ui}</Wrapper>
    </MantineProvider>
  );
};

const lg9474 = {
  airtrailId: 73,
  flightNumber: 'LG9474',
  departureTime: '2026-08-06 21:05:00',
  arrivalTime: '2026-08-06 22:35:00',
  origin: { id: 'ap-ber', iataCode: 'BER', name: 'Berlin Brandenburg' },
  destination: { id: 'ap-lux', iataCode: 'LUX', name: 'Luxembourg' },
  provider: { id: 'al-lg', code: 'LG', name: 'Luxair' },
  originCode: 'BER',
  destinationCode: 'LUX',
  airlineName: 'Luxair',
  seat: 'F17',
};

const flightOn = (arrivalTime: string, metadata: object = {}) =>
  ({
    id: 'tr-1',
    origin: 'BER',
    destination: 'LUX',
    departureTime: arrivalTime,
    arrivalTime,
    metadata,
  }) as unknown as Transportation;

beforeEach(() => {
  vi.clearAllMocks();
  context.airtrailEnabled = true;
  vi.mocked(api.getAirTrailStatus).mockResolvedValue({
    enabled: true,
    connected: true,
    name: 'Nikolaus',
    server: 'https://flights.example.com',
  });
  vi.mocked(api.saveTransportation).mockResolvedValue({ id: 'tr-new' } as never);
  vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: {} });
  vi.mocked(api.linkAirTrailFlight).mockResolvedValue({ state: 'ok', airtrailId: 73 });
  vi.mocked(api.searchAirports).mockResolvedValue({ items: [] } as never);
  vi.mocked(api.searchAirlines).mockResolvedValue({ items: [] } as never);
});

describe('filling in a flight from AirTrail', () => {
  it('offers the flights of the first day and fills in the one picked, linked once saved', async () => {
    vi.mocked(api.listAirTrailFlights).mockResolvedValue({ state: 'ok', flights: [lg9474] });
    render_(<FlightForm trip={trip} onSuccess={vi.fn()} onCancel={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'LG9474 · BER → LUX · 21:05' }));
    expect(api.listAirTrailFlights).toHaveBeenCalledWith('trip-1', '2026-08-06');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    const { entityData } = vi.mocked(api.saveTransportation).mock.calls[0][1];
    expect(entityData.origin).toBe('BER');
    expect(entityData.destination).toBe('LUX');
    expect(entityData.departureTime).toBe('2026-08-06T21:05:00Z');
    expect(entityData.arrivalTime).toBe('2026-08-06T22:35:00Z');
    expect(entityData.metadata).toMatchObject({ flightNumber: 'LG9474', seats: 'F17' });
    // The link belongs to the person, not to the flight everyone on the trip shares
    expect(entityData.metadata).not.toHaveProperty('airtrailId');
    await waitFor(() => expect(api.linkAirTrailFlight).toHaveBeenCalledWith('trip-1', 'tr-new', 73));
    expect(notifications.showErrorNotification).not.toHaveBeenCalled();
  });

  it('says when the saved flight could not be linked', async () => {
    vi.mocked(api.listAirTrailFlights).mockResolvedValue({ state: 'ok', flights: [lg9474] });
    vi.mocked(api.linkAirTrailFlight).mockResolvedValue({ state: 'not_connected' });
    const onSuccess = vi.fn();
    render_(<FlightForm trip={trip} onSuccess={onSuccess} onCancel={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'LG9474 · BER → LUX · 21:05' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(notifications.showErrorNotification).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'not_connected' })
    );
  });

  it('links nothing when no flight was picked', async () => {
    vi.mocked(api.listAirTrailFlights).mockResolvedValue({ state: 'ok', flights: [lg9474] });
    const filledIn = flightOn('2026-08-06 22:35:00.000Z', {
      origin: lg9474.origin,
      destination: lg9474.destination,
      provider: lg9474.provider,
      flightNumber: 'LG9474',
    });
    render_(<FlightForm trip={trip} transportation={filledIn} onSuccess={vi.fn()} onCancel={vi.fn()} />);
    await screen.findByRole('button', { name: 'LG9474 · BER → LUX · 21:05' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(api.linkAirTrailFlight).not.toHaveBeenCalled();
  });

  it('links nothing when the flight was changed to another one after picking', async () => {
    vi.mocked(api.listAirTrailFlights).mockResolvedValue({ state: 'ok', flights: [lg9474] });
    render_(<FlightForm trip={trip} onSuccess={vi.fn()} onCancel={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'LG9474 · BER → LUX · 21:05' }));
    const number = screen.getByLabelText('Flight Number');
    await userEvent.clear(number);
    await userEvent.type(number, 'LG9476');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(api.linkAirTrailFlight).not.toHaveBeenCalled();
  });

  it('offers nothing for a flight the person linked already', async () => {
    vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: { 'tr-1': 73 } });
    vi.mocked(api.listAirTrailFlights).mockResolvedValue({ state: 'ok', flights: [lg9474] });
    render_(
      <FlightForm
        trip={trip}
        transportation={flightOn('2026-08-06 22:35:00.000Z')}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    await waitFor(() => expect(api.listAirTrailLinks).toHaveBeenCalledWith('trip-1'));
    await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(screen.queryByTestId('airtrail-suggestions')).toBeNull());
  });

  it('asks nothing while AirTrail is off', async () => {
    context.airtrailEnabled = false;
    render_(<FlightForm trip={trip} onSuccess={vi.fn()} onCancel={vi.fn()} />);
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByTestId('airtrail-suggestions')).toBeNull();
    expect(api.getAirTrailStatus).not.toHaveBeenCalled();
  });
});

describe('adding a flight to AirTrail', () => {
  it('offers it once the flight has landed, and only when pressed', async () => {
    vi.mocked(api.addFlightToAirTrail).mockResolvedValue({ state: 'ok', airtrailId: 101 });
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flightOn('2026-01-06 22:35:00.000Z')} />);

    const button = await screen.findByRole('button', { name: 'Add to AirTrail' });
    expect(api.addFlightToAirTrail).not.toHaveBeenCalled();
    // What the links are once it is added
    vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: { 'tr-1': 101 } });
    await userEvent.click(button);
    expect(api.addFlightToAirTrail).toHaveBeenCalledWith('trip-1', 'tr-1');
    expect(await screen.findByText('In AirTrail')).toBeDefined();
  });

  it('offers nothing before the flight has landed', async () => {
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flightOn('2999-01-06 22:35:00.000Z')} />);
    await waitFor(() => expect(api.getAirTrailStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Add to AirTrail' })).toBeNull();
  });

  it('reads the arrival at the clock of the airport', async () => {
    // Landed an hour ago where it is 14 hours ahead, which this clock reads as still to come
    const wall = (zone: string, hours: number) => dayjs().add(hours, 'hour').tz(zone).format('YYYY-MM-DD HH:mm:ss');
    const landedFarEast = {
      ...flightOn(wall('Pacific/Kiritimati', -1) + '.000Z'),
      arrivalTimezone: 'Pacific/Kiritimati',
    } as Transportation;
    const { unmount } = render_(<AirTrailFlightLine tripId="trip-1" transportation={landedFarEast} />);
    expect(await screen.findByRole('button', { name: 'Add to AirTrail' })).toBeDefined();
    unmount();

    // Still an hour away where it is 11 hours behind, which this clock reads as past
    const inTheAirFarWest = {
      ...flightOn(wall('Pacific/Pago_Pago', 1) + '.000Z'),
      arrivalTimezone: 'Pacific/Pago_Pago',
    } as Transportation;
    render_(<AirTrailFlightLine tripId="trip-1" transportation={inTheAirFarWest} />);
    await waitFor(() => expect(api.listAirTrailLinks).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Add to AirTrail' })).toBeNull();
  });

  it('offers nothing while the live status says it has not landed', async () => {
    // Booked to land an hour ago, today, so its live status is asked for
    const due = dayjs().subtract(1, 'hour').format('YYYY-MM-DD HH:mm:ss') + '.000Z';
    const flight = { ...flightOn(due, { flightNumber: 'LG9474' }), type: 'flight' } as Transportation;
    vi.mocked(api.getFlightStatus).mockResolvedValue({ status: 'departed' } as never);
    const { unmount } = render_(<AirTrailFlightLine tripId="trip-1" transportation={flight} />);
    await waitFor(() => expect(api.getFlightStatus).toHaveBeenCalledWith('tr-1'));
    await waitFor(() => expect(api.listAirTrailLinks).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Add to AirTrail' })).toBeNull();
    unmount();

    vi.mocked(api.getFlightStatus).mockResolvedValue({ status: 'cancelled' } as never);
    const cancelled = render_(<AirTrailFlightLine tripId="trip-1" transportation={flight} />);
    await waitFor(() => expect(api.getFlightStatus).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: 'Add to AirTrail' })).toBeNull();
    cancelled.unmount();

    vi.mocked(api.getFlightStatus).mockResolvedValue({ status: 'landed' } as never);
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flight} />);
    expect(await screen.findByRole('button', { name: 'Add to AirTrail' })).toBeDefined();
  });

  it('asks to check AirTrail when the answer was lost', async () => {
    vi.mocked(api.addFlightToAirTrail).mockRejectedValue(new Error('Failed to fetch'));
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flightOn('2026-01-06 22:35:00.000Z')} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add to AirTrail' }));
    expect(notifications.showErrorNotification).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/Check whether the flight is in AirTrail/) })
    );
  });

  it('unlinks a flight, which can then be added again', async () => {
    vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: { 'tr-1': 101 } });
    vi.mocked(api.unlinkAirTrailFlight).mockResolvedValue({ state: 'ok' });
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flightOn('2026-01-06 22:35:00.000Z')} />);
    const unlink = await screen.findByRole('button', { name: 'Unlink' });
    vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: {} });
    await userEvent.click(unlink);
    expect(api.unlinkAirTrailFlight).toHaveBeenCalledWith('trip-1', 'tr-1');
    expect(await screen.findByRole('button', { name: 'Add to AirTrail' })).toBeDefined();
    expect(screen.queryByText('In AirTrail')).toBeNull();
  });

  it('says when the person has the flight in AirTrail already', async () => {
    vi.mocked(api.listAirTrailLinks).mockResolvedValue({ links: { 'tr-1': 101 } });
    render_(<AirTrailFlightLine tripId="trip-1" transportation={flightOn('2026-01-06 22:35:00.000Z')} />);
    expect(await screen.findByText('In AirTrail')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open AirTrail' }).getAttribute('href')).toBe(
      'https://flights.example.com/?flight=101'
    );
    expect(screen.queryByRole('button', { name: 'Add to AirTrail' })).toBeNull();
  });
});

describe('the AirTrail account', () => {
  it('connects with a key, and says flights are only added by hand', async () => {
    vi.mocked(api.getAirTrailStatus).mockResolvedValue({ enabled: true, connected: false });
    vi.mocked(api.connectAirTrail).mockResolvedValue({ enabled: true, connected: true, name: 'Nikolaus', state: 'ok' });
    render_(<AirTrailAccount />);

    expect(screen.getByText(/Flights are not synced automatically/)).toBeDefined();

    await userEvent.type(await screen.findByLabelText('API key'), 'at_live_key');
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(api.connectAirTrail).toHaveBeenCalledWith('at_live_key');
    // The test's t leaves {{name}} as it is
    expect(await screen.findByText(/Connected as/)).toBeDefined();
    expect(screen.queryByLabelText('API key')).toBeNull();
  });

  it('shows what a refused key means', async () => {
    vi.mocked(api.getAirTrailStatus).mockResolvedValue({ enabled: true, connected: false });
    vi.mocked(api.connectAirTrail).mockResolvedValue({ enabled: true, connected: false, state: 'key' });
    render_(<AirTrailAccount />);

    await userEvent.type(await screen.findByLabelText('API key'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText(/does not accept the API key/)).toBeDefined();
  });
});
