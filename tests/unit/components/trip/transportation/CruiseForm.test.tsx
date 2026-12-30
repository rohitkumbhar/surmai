import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Expense, Transportation, Trip } from '@src/types/trips';
import type { ReactNode } from 'react';

vi.mock('@src/lib/api', () => ({ saveTransportation: vi.fn(), updateTrip: vi.fn(), searchPlaces: vi.fn() }));
const settings = { offline: false };
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => settings }));
vi.mock('@src/lib/notifications.tsx', () => ({ showSaveErrorNotification: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const api = await import('@src/lib/api');
const notifications = await import('@src/lib/notifications.tsx');
const { CruiseForm } = await import('@src/components/trip/transportation/CruiseForm.tsx');

const place = (id: string, name: string) => ({ id, name });
const tampa = place('p0', 'Tampa');
const trip = {
  id: 'trip-1',
  canUpdate: true,
  startDate: '2027-03-06T00:00:00',
  endDate: '2027-03-14T00:00:00',
  destinations: [tampa, place('p3', 'Roatan')],
} as unknown as Trip;

const portCall = (id: string, name: string, day: string) => ({
  place: place(id, name),
  arrival: `2027-03-${day}T08:00:00Z`,
  allAboard: `2027-03-${day}T16:30:00Z`,
  tender: false,
});

const cruise = {
  id: 'tr-1',
  type: 'cruise',
  origin: 'Tampa',
  destination: 'Tampa',
  departureTime: '2027-03-06T16:00:00',
  arrivalTime: '2027-03-13T07:00:00',
  travellers: ['tp-1'],
  metadata: {
    provider: 'Example Cruises',
    reservation: 'ABC123',
    origin: tampa,
    destination: tampa,
    originAddress: 'Terminal 3',
    notes: '  bring motion bands ',
    ship: 'Aurora',
    cabin: '8234, deck 8',
    portCalls: [portCall('p1', 'Cozumel', '08'), portCall('p2', 'Belize City', '10')],
  },
} as unknown as Transportation;

const Providers = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MantineProvider>{children}</MantineProvider>
  </QueryClientProvider>
);

const renderForm = (entry: Transportation = cruise, expenseMap?: Map<string, Expense>) => {
  const onSuccess = vi.fn();
  render(
    <Providers>
      <CruiseForm trip={trip} cruise={entry} onSuccess={onSuccess} onCancel={vi.fn()} expenseMap={expenseMap} />
    </Providers>
  );
  return onSuccess;
};

const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
/** Picks a place for a field from the trip's destinations, in the list that field opened */
const pick = async (field: HTMLElement, name: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, name.slice(0, 3));
  await waitFor(() => expect(field.getAttribute('aria-controls')).toBeTruthy());
  const list = document.getElementById(field.getAttribute('aria-controls') as string) as HTMLElement;
  await userEvent.click(within(list).getByRole('option', { name: new RegExp(name), hidden: true }));
};
const embarkation = () => screen.getByRole('textbox', { name: /Embarkation port/ });
const disembarkation = () => screen.getByRole('textbox', { name: /Disembarkation port/ });
const destinationsBox = () => screen.getByRole('checkbox', { name: /destinations/ });
const payload = () => vi.mocked(api.saveTransportation).mock.calls[0][1];
const savedPorts = () =>
  (payload().entityData as any).metadata.portCalls.map((call: any) => call.place.name);

describe('CruiseForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.saveTransportation).mockResolvedValue(undefined as never);
    vi.mocked(api.updateTrip).mockResolvedValue(undefined as never);
    settings.offline = false;
    vi.mocked(api.searchPlaces).mockResolvedValue({ items: [], more: false });
  });

  it('saves a cruise as its own type and changes nothing that was not edited', async () => {
    const onSuccess = renderForm();
    await save();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(payload()).toMatchObject({
      entityId: 'tr-1',
      entityData: {
        type: 'cruise',
        origin: 'Tampa',
        destination: 'Tampa',
        departureTime: '2027-03-06T16:00:00Z',
        arrivalTime: '2027-03-13T07:00:00Z',
        travellers: ['tp-1'],
        metadata: {
          provider: 'Example Cruises',
          reservation: 'ABC123',
          originAddress: 'Terminal 3',
          notes: 'bring motion bands',
          ship: 'Aurora',
          cabin: '8234, deck 8',
          portCalls: cruise.metadata.portCalls,
        },
      },
    });
    expect(payload().expense).toBeUndefined();
  });

  it('removes the right port and leaves the others with their names', async () => {
    renderForm();
    await userEvent.click(within(screen.getAllByTestId('port-call')[0]).getByRole('button', { name: 'Remove port' }));

    const left = screen.getAllByTestId('port-call');
    expect(left).toHaveLength(1);
    expect(within(left[0]).getByDisplayValue('Belize City')).toBeDefined();
    await save();

    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(savedPorts()).toEqual(['Belize City']);
  });

  it('picks another port after one above it was removed', async () => {
    renderForm();
    await userEvent.click(within(screen.getAllByTestId('port-call')[0]).getByRole('button', { name: 'Remove port' }));
    await userEvent.click(within(screen.getByTestId('port-call')).getByDisplayValue('Belize City'));
    // The ports at both ends have the same options, and this list is the last
    const options = await screen.findAllByRole('option', { name: /Roatan/, hidden: true });
    await userEvent.click(options[options.length - 1]);
    await save();

    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(savedPorts()).toEqual(['Roatan']);
  });

  it('does not save a port that was typed but not picked, or a port outside the cruise', async () => {
    const outside = structuredClone(cruise);
    // The day after the cruise returns
    outside.metadata.portCalls[1].arrival = '2027-03-14T20:00:00Z';
    outside.metadata.portCalls[1].allAboard = '2027-03-14T18:00:00Z';
    renderForm(outside);
    await userEvent.click(screen.getByRole('button', { name: 'Add port' }));
    await userEvent.type(within(screen.getAllByTestId('port-call')[2]).getByRole('textbox', { name: /^Port/ }), 'Somewhere');
    await save();

    expect(await screen.findByText('This is not during the cruise')).toBeDefined();
    expect(screen.getByText('This is before the arrival')).toBeDefined();
    expect(screen.getByText('Pick a place from the list')).toBeDefined();
    expect(api.saveTransportation).not.toHaveBeenCalled();
  });

  describe('the days of the cruise', () => {
    /** The cruise with its times changed, as stored */
    const withTimes = (departure: string, arrival: string, port: string) => {
      const entry = structuredClone(cruise);
      Object.assign(entry, { departureTime: departure, arrivalTime: arrival });
      // One port, so that it is the only one the days are checked for
      entry.metadata.portCalls = [{ ...entry.metadata.portCalls[0], arrival: port, allAboard: '' }];
      return entry;
    };

    it('compares days, not times, which can be in different time zones', async () => {
      // Back on the morning of the day it left, and a port on that day before it set sail and on the day it returns
      // after it came back: all on days of the cruise
      const onSuccess = renderForm(withTimes('2027-03-06T16:00:00', '2027-03-13T07:00:00', '2027-03-06T08:00:00Z'));
      await save();
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());

      vi.clearAllMocks();
      document.body.innerHTML = '';
      const again = renderForm(withTimes('2027-03-06T16:00:00', '2027-03-06T07:00:00', '2027-03-06T20:00:00Z'));
      await save();
      await waitFor(() => expect(again).toHaveBeenCalled());
      expect(screen.queryByText('The return is before the departure')).toBeNull();
    });

    it('does not save a return on a day before the departure', async () => {
      renderForm(withTimes('2027-03-06T16:00:00', '2027-03-05T20:00:00', '2027-03-06T18:00:00Z'));
      await save();

      expect(await screen.findByText('The return is before the departure')).toBeDefined();
      expect(api.saveTransportation).not.toHaveBeenCalled();
    });

    it('does not save a port on a day before the cruise', async () => {
      renderForm(withTimes('2027-03-06T16:00:00', '2027-03-13T07:00:00', '2027-03-05T20:00:00Z'));
      await save();

      expect(await screen.findByText('This is not during the cruise')).toBeDefined();
      expect(api.saveTransportation).not.toHaveBeenCalled();
    });

    it('does not save a cruise without its departure and return, which it needs to be shown on its days', async () => {
      const entry = structuredClone(cruise);
      Object.assign(entry, { departureTime: '', arrivalTime: '' });
      entry.metadata.portCalls = [];
      renderForm(entry);
      await save();

      expect(await screen.findByText('Enter when the cruise departs')).toBeDefined();
      expect(screen.getByText('Enter when the cruise returns')).toBeDefined();
      expect(api.saveTransportation).not.toHaveBeenCalled();
    });
  });

  it('does not save the old place when the name of a port is changed without picking one', async () => {
    renderForm();
    await userEvent.type(screen.getByRole('textbox', { name: /Embarkation port/ }), ' Bay');
    await userEvent.type(within(screen.getAllByTestId('port-call')[0]).getByRole('textbox', { name: /^Port/ }), ' Island');
    await save();

    expect(await screen.findAllByText('Pick a place from the list')).toHaveLength(2);
    expect(api.saveTransportation).not.toHaveBeenCalled();
  });

  it('keeps a port whose name was changed back', async () => {
    const onSuccess = renderForm();
    await userEvent.type(screen.getByRole('textbox', { name: /Disembarkation port/ }), 'x{Backspace}');
    await save();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(payload().entityData).toMatchObject({ destination: 'Tampa', metadata: { destination: tampa } });
  });

  it('does not save a port without its arrival, which it needs to be shown on a day', async () => {
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Add port' }));
    const port = screen.getAllByTestId('port-call')[2];
    await userEvent.type(within(port).getByRole('textbox', { name: /^Port/ }), 'Roa');
    const options = await screen.findAllByRole('option', { name: /Roatan/, hidden: true });
    await userEvent.click(options[options.length - 1]);
    await save();

    expect(await within(port).findByText('Enter when the ship arrives')).toBeDefined();
    expect(api.saveTransportation).not.toHaveBeenCalled();
  });

  it('saves the port picked after typing, and shows its name', async () => {
    renderForm();
    await userEvent.click(within(screen.getAllByTestId('port-call')[0]).getByRole('button', { name: 'Remove port' }));
    const field = within(screen.getByTestId('port-call')).getByRole('textbox', { name: /^Port/ });
    await userEvent.clear(field);
    await userEvent.type(field, 'Roa');
    const options = await screen.findAllByRole('option', { name: /Roatan/, hidden: true });
    await userEvent.click(options[options.length - 1]);

    expect(within(screen.getByTestId('port-call')).getByDisplayValue('Roatan')).toBeDefined();
    await save();
    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(savedPorts()).toEqual(['Roatan']);
  });

  it('notes the ports that cannot be put on the map, at the ends too', async () => {
    const located = (id: string, name: string) => ({ ...place(id, name), latitude: '27.9', longitude: '-82.4' });
    const mixed = structuredClone(cruise);
    mixed.metadata.origin = located('p0', 'Tampa');
    mixed.metadata.portCalls[0].place = located('p1', 'Cozumel');
    renderForm(mixed);

    // The disembarkation port and Belize City have no location
    expect(screen.getAllByTestId('port-not-on-map')).toHaveLength(2);
    const [cozumel, belize] = screen.getAllByTestId('port-call');
    expect(within(cozumel).queryByTestId('port-not-on-map')).toBeNull();
    expect(within(belize).getByText("This port has no location, so it won't appear on the map")).toBeDefined();
  });

  describe('a new cruise', () => {
    const renderNew = () => {
      const onSuccess = vi.fn();
      render(
        <Providers>
          <CruiseForm trip={trip} onSuccess={onSuccess} onCancel={vi.fn()} />
        </Providers>
      );
      return onSuccess;
    };

    it('ends where it starts unless told otherwise', async () => {
      renderNew();
      await pick(embarkation(), 'Tampa');

      expect(disembarkation()).toHaveProperty('value', 'Tampa');
      // Changing where it starts afterwards leaves where it ends
      await pick(embarkation(), 'Roatan');
      expect(disembarkation()).toHaveProperty('value', 'Tampa');
    });

    it('leaves a disembarkation port that was picked or typed first', async () => {
      renderNew();
      await pick(disembarkation(), 'Roatan');
      await pick(embarkation(), 'Tampa');
      expect(disembarkation()).toHaveProperty('value', 'Roatan');
    });

    it('offers to add its ports to the destinations', () => {
      renderNew();
      expect(destinationsBox()).toHaveProperty('checked', true);
    });

    it('does not offer it offline', () => {
      settings.offline = true;
      renderNew();
      expect(screen.queryByRole('checkbox', { name: /destinations/ })).toBeNull();
    });

    it('leaves a disembarkation port that is being typed', async () => {
      renderNew();
      await userEvent.type(disembarkation(), 'Somewh');
      await pick(embarkation(), 'Tampa');
      expect(disembarkation()).toHaveProperty('value', 'Somewh');
    });
  });

  it('does not fill in the disembarkation port of a cruise being edited', async () => {
    renderForm();
    await pick(embarkation(), 'Roatan');
    expect(disembarkation()).toHaveProperty('value', 'Tampa');
  });

  it('has no fields for a deck, dining or a location, which go elsewhere or not at all', () => {
    renderForm();
    for (const name of [/^Deck/, /^Dining/, /^Latitude/, /^Longitude/]) {
      expect(screen.queryByRole('textbox', { name })).toBeNull();
    }
  });

  describe('the times in port', () => {
    const allAboardPicker = async (port: HTMLElement) => {
      await userEvent.click(within(port).getByTestId('port-all-aboard'));
      return screen.findByRole('dialog');
    };
    const enabledDays = (dialog: HTMLElement) =>
      within(dialog)
        .getAllByRole('button', { name: /^\d+ March 2027$/ })
        .filter((day) => !day.hasAttribute('data-disabled') && !(day as HTMLButtonElement).disabled)
        .map((day) => day.textContent);

    it('opens all aboard on the day of the arrival, with the days before it closed', async () => {
      const open = structuredClone(cruise);
      open.metadata.portCalls[0].allAboard = '';
      renderForm(open);

      const dialog = await allAboardPicker(screen.getAllByTestId('port-call')[0]);
      expect(within(dialog).getByText('March 2027')).toBeDefined();
      expect(enabledDays(dialog)[0]).toBe('8');
    });

    it('moves the all-aboard picker to an arrival as soon as it is picked', async () => {
      renderForm();
      await userEvent.click(screen.getByRole('button', { name: 'Add port' }));
      const port = screen.getAllByTestId('port-call')[2];
      await userEvent.click(within(port).getByTestId('port-arrival'));
      const arrivalDialog = await screen.findByRole('dialog');
      await userEvent.click(within(arrivalDialog).getByRole('button', { name: '11 March 2027' }));
      await userEvent.click(within(arrivalDialog).getByRole('button', { name: 'Submit Date' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      expect(enabledDays(await allAboardPicker(port))[0]).toBe('11');
    });

    it('notes a night in port, and saves it', async () => {
      const overnight = structuredClone(cruise);
      overnight.metadata.portCalls[1].allAboard = '2027-03-11T14:00:00Z';
      const onSuccess = renderForm(overnight);

      const [cozumel, belize] = screen.getAllByTestId('port-call');
      expect(within(cozumel).queryByText('Overnight stay')).toBeNull();
      expect(within(belize).getByText('Overnight stay')).toBeDefined();
      await save();
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    });
  });

  it('names the expense after the ship', async () => {
    const expense = { id: 'exp-1', cost: { value: 2400, currency: 'USD' } } as unknown as Expense;
    renderForm({ ...cruise, expenseId: 'exp-1' }, new Map([['exp-1', expense]]));
    await save();

    await waitFor(() => expect(api.saveTransportation).toHaveBeenCalledTimes(1));
    expect(payload()).toMatchObject({ existingExpenseId: 'exp-1', expense: { name: 'Cruise: Aurora' } });
  });

  describe("the trip's destinations", () => {
    it('are left alone unless asked, when a cruise is edited', async () => {
      const onSuccess = renderForm();
      expect(destinationsBox()).toHaveProperty('checked', false);
      await save();

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(api.updateTrip).not.toHaveBeenCalled();
    });

    it('get every port, the ends too, and the form closes even when only that fails', async () => {
      vi.mocked(api.updateTrip).mockRejectedValue(new Error('no'));
      const withHome = structuredClone(cruise);
      withHome.metadata.origin = { id: 'p9', name: 'Galveston' };
      const onSuccess = renderForm(withHome);
      await userEvent.click(destinationsBox());
      await save();

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      const [, data] = vi.mocked(api.updateTrip).mock.calls[0];
      // It sails from Galveston to Tampa, so the ports before Tampa go in front of it; Roatan stays where it was
      expect(data.destinations?.map((place) => place.name)).toEqual(['Galveston', 'Cozumel', 'Belize City', 'Tampa', 'Roatan']);
      expect(api.saveTransportation).toHaveBeenCalledTimes(1);
      expect(notifications.showSaveErrorNotification).toHaveBeenCalledTimes(1);
    });

    it('follow the order the ship sails in, not the order the ports were entered', async () => {
      const onSuccess = renderForm();
      // Entered last, but the ship calls there first
      await userEvent.click(screen.getByRole('button', { name: 'Add port' }));
      const port = screen.getAllByTestId('port-call')[2];
      await userEvent.type(within(port).getByRole('textbox', { name: /^Port/ }), 'Roa');
      const options = await screen.findAllByRole('option', { name: /Roatan/, hidden: true });
      await userEvent.click(options[options.length - 1]);
      await userEvent.click(within(port).getByTestId('port-arrival'));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: '7 March 2027' }));
      await userEvent.click(within(dialog).getByRole('button', { name: 'Submit Date' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await userEvent.click(destinationsBox());
      await save();

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(savedPorts()).toEqual(['Roatan', 'Cozumel', 'Belize City']);
      const [, data] = vi.mocked(api.updateTrip).mock.calls[0];
      expect(data.destinations?.map((place) => place.name)).toEqual(['Tampa', 'Roatan', 'Cozumel', 'Belize City']);
    });

    it('are not saved when every port is there already', async () => {
      const known = structuredClone(cruise);
      known.metadata.portCalls = [portCall('p3', 'Roatán', '08')];
      const onSuccess = renderForm(known);
      await userEvent.click(destinationsBox());
      await save();

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect(api.updateTrip).not.toHaveBeenCalled();
    });

    it("keep a port's time zone, which the cruise saves without", async () => {
      const zoned = structuredClone(cruise);
      zoned.metadata.portCalls = [{ ...portCall('p1', 'Cozumel', '08'), place: { id: 'p1', name: 'Cozumel', timezone: 'America/Cancun' } }];
      const onSuccess = renderForm(zoned);
      await userEvent.click(destinationsBox());
      await save();

      await waitFor(() => expect(onSuccess).toHaveBeenCalled());
      expect((payload().entityData as any).metadata.portCalls[0].place).not.toHaveProperty('timezone');
      const [, data] = vi.mocked(api.updateTrip).mock.calls[0];
      expect(data.destinations?.find((place) => place.name === 'Cozumel')).toMatchObject({ timezone: 'America/Cancun' });
    });
  });
});
