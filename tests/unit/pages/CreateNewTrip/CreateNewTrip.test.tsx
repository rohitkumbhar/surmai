import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

import { CreateNewTrip } from '@src/pages/trips/CreateNewTrip';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

vi.mock('@src/lib/api', () => ({ createTrip: vi.fn(), searchPlaces: vi.fn() }));
vi.mock('@src/lib/api/pocketbase/traveller_profiles.ts', () => ({ listTravellerProfiles: async () => [] }));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@src/components/nav/Header.tsx', () => ({ Header: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

it('lets the trip be created when the dates are filled in last', async () => {
  const Wrapper = withQueryClient();
  render(
    <MantineProvider env="test">
      <MemoryRouter>
        <Wrapper>
          <CreateNewTrip />
        </Wrapper>
      </MemoryRouter>
    </MantineProvider>
  );
  const create = screen.getByRole<HTMLButtonElement>('button', { name: 'Create Trip' });
  const day = (date: number) => screen.getByRole('button', { name: dayjs().date(date).format('D MMMM YYYY') });

  await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), 'Lisbon');
  await userEvent.click(screen.getByTestId('trip-dates'));
  await userEvent.click(day(10));
  expect(create.disabled).toBe(true);

  await userEvent.click(day(12));
  expect(create.disabled).toBe(false);
});
