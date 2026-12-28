import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';

import type { TravellerProfile } from '@src/types/trips';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));

const travellers = [
  { id: 'tp-1', legalName: 'Ada Lovelace' },
  { id: 'tp-2', legalName: 'Alan Turing' },
] as unknown as TravellerProfile[];

const show = (props: Partial<Parameters<typeof PersonSelect>[0]> = {}) => {
  const onChange = vi.fn();
  render(
    <MantineProvider>
      <PersonSelect label="Booked by" tripTravellers={travellers} onChange={onChange} {...props} />
    </MantineProvider>
  );
  return onChange;
};

const field = () => screen.queryByRole('combobox', { name: 'Booked by' }) as HTMLInputElement | null;

describe('PersonSelect', () => {
  it('is a button until it is wanted, and offers the travelers then', async () => {
    const onChange = show();
    expect(field()).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Booked by' }));
    await userEvent.click(field()!);
    await userEvent.click(await screen.findByRole('option', { name: 'Alan Turing', hidden: true }));
    expect(onChange).toHaveBeenCalledWith('tp-2', expect.anything());
  });

  it('shows who was chosen before', () => {
    show({ defaultValue: 'tp-1' });
    expect(field()?.value).toBe('Ada Lovelace');
  });

  it('keeps someone who is no longer on the trip', () => {
    show({ defaultValue: 'tp-9' });
    expect(field()?.value).toBe('Another traveler');
  });

  it('is left out when the trip has no travelers', () => {
    show({ tripTravellers: [], open: true });
    expect(field()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Booked by' })).toBeNull();
  });
});
