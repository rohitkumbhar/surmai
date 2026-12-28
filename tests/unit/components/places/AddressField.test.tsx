import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlaceSuggestion } from '@src/lib/api';
import type { Trip } from '@src/types/trips';

const suggestPlaces = vi.fn();
vi.mock('@src/lib/api', () => ({ suggestPlaces: (...args: unknown[]) => suggestPlaces(...args) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));
const settings = { placesExplorerEnabled: true, offline: false };
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => settings }));

const { AddressField } = await import('@src/components/places/AddressField.tsx');
const { addressFor, locationAt, stationAddressFor, whereToFind } = await import('@src/components/places/placeAddress.ts');

const trip = { id: 'trip1', destinations: [{ id: 'paris', name: 'Paris' }] } as unknown as Trip;
const regina: PlaceSuggestion = {
  id: 'way/1',
  name: 'Hôtel Regina',
  kind: 'hotel',
  latitude: 48.864,
  longitude: 2.3323,
  address: '2 Place des Pyramides, Paris',
  destinationId: 'paris',
};

describe('addressFor', () => {
  it('writes the address, and never the name in its place', () => {
    const at = (address?: string) => ({ ...regina, address });
    expect(addressFor(regina, 'Paris')).toBe('2 Place des Pyramides, Paris');
    expect(addressFor(at('2 Place des Pyramides'), 'Paris')).toBe('2 Place des Pyramides, Paris');
    // Only the city, or nothing, is on the map
    expect(addressFor(at('Paris'), 'Paris')).toBe('Paris');
    expect(addressFor(at(), 'Paris')).toBe('Paris');
    expect(addressFor(at())).toBe('');
  });
});

describe('stationAddressFor', () => {
  it('begins with the name, and says the city once', () => {
    const at = (name: string, address?: string) => stationAddressFor({ name, address }, 'Paris');
    expect(at('Gare de Lyon')).toBe('Gare de Lyon, Paris');
    expect(at('Gare de Lyon', '20 Boulevard Diderot')).toBe('Gare de Lyon, 20 Boulevard Diderot, Paris');
    expect(at('Paris Gare de Lyon')).toBe('Paris Gare de Lyon');
    expect(stationAddressFor({ name: 'Gare de Lyon' })).toBe('Gare de Lyon');
  });
});

describe('whereToFind', () => {
  const location = { id: 'way/1', name: 'Hôtel Regina', latitude: 1, longitude: 2, address: 'Paris' };
  const metadata = { location };

  it('looks up the place that was picked, which the address may not tell', () => {
    expect(whereToFind({ name: 'Bus tour', address: 'Paris', metadata })).toEqual({
      query: 'Hôtel Regina, Paris',
      label: 'Hôtel Regina, Paris',
    });
    // The name of the entry is beside it already
    expect(whereToFind({ name: 'Hôtel Regina', address: 'Paris', metadata })).toEqual({
      query: 'Hôtel Regina, Paris',
      label: 'Paris',
    });
  });

  it('goes by the address alone when it was typed or has the name', () => {
    const plain = (address: string) => ({ query: address, label: address });
    expect(whereToFind({ name: 'Bus tour', address: 'Lyon', metadata })).toEqual(plain('Lyon'));
    expect(whereToFind({ name: 'Bus tour', address: 'Lyon' })).toEqual(plain('Lyon'));
    const before = 'Hôtel Regina, Paris';
    expect(
      whereToFind({ name: 'Bus tour', address: before, metadata: { location: { ...location, address: before } } })
    ).toEqual(plain(before));
    expect(whereToFind({ name: 'Bus tour' })).toEqual(plain(''));
  });
});

describe('locationAt', () => {
  it('is only good for the address it was picked for', () => {
    const location = { id: 'way/1', name: 'X', latitude: 1, longitude: 2, address: 'X, Paris' };
    expect(locationAt(' X, Paris', location)).toBe(location);
    expect(locationAt('Y, Paris', location)).toBeUndefined();
    expect(locationAt(undefined, { ...location, address: '' })).toBeUndefined();
    expect(locationAt('X', 'X')).toBeUndefined();
  });
});

describe('AddressField', () => {
  const onChange = vi.fn();
  const onPick = vi.fn();
  const renderField = (defaultValue?: string) =>
    render(
      <MantineProvider>
        <AddressField
          trip={trip}
          destinationId="paris"
          only="stays"
          defaultValue={defaultValue}
          onChange={onChange}
          onPick={onPick}
          label="Address"
          description="Where it is"
        />
      </MantineProvider>
    );
  const field = () => screen.getByRole('textbox', { name: /Address/ });

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(settings, { placesExplorerEnabled: true, offline: false });
    suggestPlaces.mockResolvedValue({ places: [regina] });
  });

  it('fills in the address of a place that is picked, and says where it is', async () => {
    renderField();
    await userEvent.type(field(), 'regi');
    await userEvent.click(await screen.findByText('Hôtel Regina'));

    // Once for all the letters, and not again for the address
    expect(suggestPlaces).toHaveBeenCalledExactlyOnceWith('trip1', {
      text: 'regi',
      destinationId: 'paris',
      only: 'stays',
    });
    expect(field()).toHaveValue('2 Place des Pyramides, Paris');
    expect(onChange).toHaveBeenLastCalledWith('2 Place des Pyramides, Paris');
    expect(onPick).toHaveBeenCalledWith({
      place: regina,
      destination: trip.destinations![0],
      location: {
        id: 'way/1',
        name: 'Hôtel Regina',
        latitude: 48.864,
        longitude: 2.3323,
        address: '2 Place des Pyramides, Paris',
      },
    });

    // It says which place that is, until the address is another one
    expect(screen.getByText('The pin goes to {{name}}')).toBeInTheDocument();
    await userEvent.type(field(), '!');
    expect(screen.queryByText('The pin goes to {{name}}')).toBeNull();
  });

  it('asks again while places are on their way', async () => {
    suggestPlaces.mockResolvedValueOnce({ places: [], preparing: true });
    renderField();
    await userEvent.type(field(), 'regi');
    expect(await screen.findByText('Hôtel Regina', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(suggestPlaces).toHaveBeenCalledTimes(2);
  });

  it('takes any address when nothing can be suggested', async () => {
    suggestPlaces.mockRejectedValue(new Error('nope'));
    renderField('At');
    await userEvent.type(field(), ' home');
    await waitFor(() => expect(suggestPlaces).toHaveBeenCalled());
    expect(field()).toHaveValue('At home');
    expect(onChange).toHaveBeenLastCalledWith('At home');
    expect(onPick).not.toHaveBeenCalled();
  });

  it.each([{ placesExplorerEnabled: false }, { offline: true }])('is a plain field with %o', async (setting) => {
    Object.assign(settings, setting);
    renderField();
    expect(field()).not.toHaveAttribute('placeholder');
    await userEvent.type(field(), 'regina');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(suggestPlaces).not.toHaveBeenCalled();
  });
});
