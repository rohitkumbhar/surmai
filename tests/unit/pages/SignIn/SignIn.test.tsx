import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

vi.mock('@src/lib/api', () => ({
  authWithUsernameAndPassword: vi.fn(),
  listAuthMethods: vi.fn().mockResolvedValue({
    password: { enabled: false },
    oauth2: { enabled: true, providers: [{ name: 'oidc', displayName: 'Our SSO' }] },
  }),
  requestEmailVerification: vi.fn(),
  sendResetPasswordRequest: vi.fn(),
  signInAsAdministrator: vi.fn(),
  startOAuthFlow: vi.fn(),
}));

const site = vi.hoisted(() => ({ signupsEnabled: false }));
vi.mock('@src/app/useSurmaiContext.ts', () => ({
  useSurmaiContext: () => ({ signupsEnabled: site.signupsEnabled, isMobile: false, demoMode: false }),
}));

vi.mock('@src/lib/hooks/usePageTitle.ts', () => ({ useDefaultPageTitle: vi.fn() }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_: string, text: string, values?: { name?: string }) => text.replace('{{ name }}', values?.name || ''),
  }),
}));

const api = await import('@src/lib/api');
const { SignIn } = await import('@src/pages/SignIn/SignIn.tsx');

// What the server answers when the rule for new accounts says no
const refused = { status: 400, response: { message: 'Failed to create record.', data: {} } };

it.each<[string, object, RegExp, boolean?]>([
  ['there is no account and signups are off', { status: 403 }, /Ask an administrator/],
  ['there is no account and only the form makes one', refused, /Create one first/, true],
  [
    'the provider has not verified the address',
    {
      status: 400,
      response: { message: 'Failed to create record.', data: { email: { code: 'validation_required' } } },
    },
    /Our SSO has not verified your email address/,
  ],
  ['anything else goes wrong', { status: 0 }, /Signing in with Our SSO did not work/],
])('says so when %s', async (_, error, message, signupsEnabled = false) => {
  site.signupsEnabled = signupsEnabled;
  vi.mocked(api.startOAuthFlow).mockRejectedValue(error);
  render(
    <MantineProvider>
      <MemoryRouter>
        <SignIn />
      </MemoryRouter>
    </MantineProvider>
  );

  await userEvent.click(await screen.findByRole('button', { name: 'Sign In With Our SSO' }));

  expect(await screen.findByText(message)).toBeInTheDocument();
});

it('lets administrators sign in with their password when nobody else can', async () => {
  // PocketBase answers 403 when password login is off, and only an administrator is asked for here
  vi.mocked(api.signInAsAdministrator).mockRejectedValue({ status: 400, message: 'Failed to authenticate.' });
  site.signupsEnabled = true;
  render(
    <MantineProvider>
      <MemoryRouter>
        <SignIn />
      </MemoryRouter>
    </MantineProvider>
  );

  await screen.findByRole('button', { name: 'Sign In With Our SSO' });
  expect(screen.queryByLabelText(/Email Address/)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Administrator sign-in' }));
  await userEvent.type(screen.getByLabelText(/Email Address/), 'admin@example.com');
  await userEvent.type(screen.getByLabelText(/^Password/), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

  expect(api.signInAsAdministrator).toHaveBeenCalledWith({ email: 'admin@example.com', password: 'secret' });
  expect(api.authWithUsernameAndPassword).not.toHaveBeenCalled();
  expect(await screen.findByText('Failed to authenticate.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create An Account' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Forgot Password' })).toBeNull();
});
