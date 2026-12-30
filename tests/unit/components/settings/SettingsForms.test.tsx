import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { ReactElement } from 'react';

vi.mock('@src/lib/api', () => ({
  getSettingsForKey: vi.fn(),
  setSettingsForKey: vi.fn(),
  getSmtpSettings: vi.fn(),
  setEmailVerificationRequired: vi.fn(),
  getPlacesExplorerStatus: vi.fn().mockResolvedValue(null),
  refreshPlacesExplorer: vi.fn(),
  sendTestPrompt: vi.fn(),
  testImapConnectivity: vi.fn(),
  triggerImportBookingsJob: vi.fn(),
  setWhoCanSignUp: vi.fn(),
  whoCanSignUp: ({ who }: { who: string }) => who,
}));

vi.mock('@src/lib/notifications.tsx', () => ({
  showErrorNotification: vi.fn(),
  showSaveSuccessNotification: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_: string, fallback: string) => fallback, i18n: { language: 'en-US' } }),
}));

const api = await import('@src/lib/api');
const notifications = await import('@src/lib/notifications.tsx');
const { FlightInfoProviderSettings } = await import('@src/components/settings/FlightInfoProviderSettings.tsx');
const { OpenAIEndpointConfiguration } = await import('@src/components/settings/OpenAIEndpointConfiguration.tsx');
const { ImportBookingsConfiguration } = await import('@src/components/settings/ImportBookingsConfiguration.tsx');
const { SignupSettings } = await import('@src/components/settings/SignupSettings.tsx');
const { RequireVerifiedEmail } = await import('@src/components/settings/RequireVerifiedEmail.tsx');
const { MapTilesSettingsCard } = await import('@src/components/settings/MapSettings.tsx');
const { PlacesExplorerSettingsCard } = await import('@src/components/settings/PlacesExplorerSettings.tsx');

// As in main.tsx
dayjs.extend(relativeTime);

const renderSetting = (ui: ReactElement) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <ModalsProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>
  );

// Each of these settings is stored with an `enabled` flag alongside the
// credentials it needs. A form that only filled itself in when the flag was
// set showed blank fields for a saved-but-disabled setting, and turning it
// back on wrote those blanks over the stored values.
describe('Settings forms for a setting saved as disabled', () => {
  const mailbox = {
    enabled: false,
    imapHost: 'imap.example.com',
    imapPort: 993,
    imapUser: 'bookings@example.com',
    imapPassword: 'stored-imap-password',
    filterEmailAddress: 'trips@example.com',
  };
  const storedWithAi = (provider: object, email: object) =>
    vi
      .mocked(api.getSettingsForKey)
      .mockImplementation((async (key: string) => (key === 'openai_endpoint_config' ? provider : email)) as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.setSettingsForKey).mockResolvedValue(undefined as never);
  });

  it('keeps the stored flight info provider when it is re-enabled', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({
      enabled: false,
      provider: 'flightaware',
      apiKey: 'stored-flight-key',
    } as never);

    renderSetting(<FlightInfoProviderSettings />);

    // Filled in while the setting is still disabled.
    expect(await screen.findByDisplayValue('stored-flight-key')).toBeDefined();

    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('flight_info_provider', {
        enabled: true,
        provider: 'flightaware',
        apiKey: 'stored-flight-key',
      });
    });
  });

  it('turns flight notifications on without losing the rest of the setting', async () => {
    vi.mocked(api.getSettingsForKey).mockImplementation(async (key: string) =>
      key === 'flight_info_provider'
        ? ({ enabled: true, provider: 'flightaware', apiKey: 'k', baseUrl: 'https://proxy.example' } as never)
        : (undefined as never)
    );

    renderSetting(<FlightInfoProviderSettings />);

    expect(await screen.findByDisplayValue('k')).toBeDefined();
    expect(screen.queryByLabelText(/Lookups a month/)).toBeNull();
    await userEvent.click(await screen.findByRole('switch', { name: /Tell people when their flight changes/ }));
    const limit = screen.getByLabelText(/Lookups a month/);
    expect(limit).toHaveProperty('value', '900');
    await userEvent.clear(limit);
    await userEvent.type(limit, '2000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('flight_info_provider', {
        enabled: true,
        provider: 'flightaware',
        apiKey: 'k',
        baseUrl: 'https://proxy.example',
        alerts: true,
        monthlyLookups: 2000,
      });
    });
  });

  it('keeps the stored assistant endpoint when it is re-enabled', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({
      enabled: false,
      endpoint: 'http://ollama:11434/v1',
      apiKey: 'stored-openai-key',
      model: 'gpt-oss:20b',
    } as never);

    renderSetting(<OpenAIEndpointConfiguration />);

    // Filled in while the setting is still disabled.
    expect(await screen.findByDisplayValue('http://ollama:11434/v1')).toBeDefined();
    expect(screen.getByDisplayValue('stored-openai-key')).toBeDefined();
    expect(screen.getByDisplayValue('gpt-oss:20b')).toBeDefined();

    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('openai_endpoint_config', {
        enabled: true,
        endpoint: 'http://ollama:11434/v1',
        apiKey: 'stored-openai-key',
        model: 'gpt-oss:20b',
      });
    });
  });

  it('keeps the stored mailbox credentials when booking import is re-enabled', async () => {
    storedWithAi({ enabled: true, endpoint: 'http://ollama:11434/v1', model: 'gpt-oss:20b' }, mailbox);

    renderSetting(<ImportBookingsConfiguration />);

    // Filled in while the setting is still disabled.
    expect(await screen.findByDisplayValue('imap.example.com')).toBeDefined();
    expect(screen.getByDisplayValue('stored-imap-password')).toBeDefined();
    // The dry run needs no mailbox, so its link shows while the import is off.
    expect(
      screen
        .getByRole('link', { name: 'Test the assistant with an email, without importing anything' })
        .getAttribute('href')
    ).toBe('/settings/assistant-test');

    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('email_sync_config', {
        enabled: true,
        imapHost: 'imap.example.com',
        imapPort: 993,
        imapUser: 'bookings@example.com',
        imapPassword: 'stored-imap-password',
        filterEmailAddress: 'trips@example.com',
      });
    });
  });

  it('does not turn booking import on without the AI provider', async () => {
    storedWithAi({ enabled: false, endpoint: 'http://ollama:11434/v1', model: 'gpt-oss:20b' }, mailbox);
    renderSetting(<ImportBookingsConfiguration />);

    expect(await screen.findByText('Set up the AI provider first')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the AI provider' }).getAttribute('href')).toBe('/settings#assistant');
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import Bookings' })).toBeDisabled();
  });

  it('says that booking import is paused without the AI provider, and lets it be turned off', async () => {
    storedWithAi({ enabled: true, endpoint: 'http://ollama:11434/v1', model: '' }, { ...mailbox, enabled: true });
    renderSetting(<ImportBookingsConfiguration />);

    expect(await screen.findByText('Email import is paused')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.setSettingsForKey).toHaveBeenCalledWith('email_sync_config', { ...mailbox, enabled: false })
    );
  });

  it('leaves the form closed and empty when there is nothing stored', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue(undefined as never);

    renderSetting(<OpenAIEndpointConfiguration />);

    const toggle = await screen.findByRole('switch');
    expect((toggle as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByDisplayValue('http://ollama:11434/v1')).toBeNull();
  });
});

describe('Map tile settings', () => {
  const warning = 'No tile server chosen yet';
  const openStreetMap = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: 'OpenStreetMap' };
  const stored = (tiles: object) =>
    vi
      .mocked(api.getSettingsForKey)
      .mockImplementation((async (key: string) =>
        key === 'map_tiles' ? tiles : { enabled: false, overpassUrl: '' }) as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.setSettingsForKey).mockResolvedValue(undefined as never);
    // The growing text area waits for fonts, which jsdom does not have
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
  });

  // A new server stores OpenStreetMap's tiles, which nobody has agreed to yet
  it('warns until an administrator saves the default on purpose', async () => {
    stored(openStreetMap);
    renderSetting(<MapTilesSettingsCard />);

    expect(await screen.findByText(warning)).toBeTruthy();
    stored({ ...openStreetMap, chosen: true });
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);

    expect(api.setSettingsForKey).toHaveBeenCalledWith('map_tiles', expect.objectContaining({ chosen: true }));
    await waitFor(() => expect(screen.queryByText(warning)).toBeNull());
  });

  it('does not warn about a tile server of their own', async () => {
    stored({ url: 'https://tiles.example.org/{z}/{x}/{y}.png', attribution: '' });
    renderSetting(<MapTilesSettingsCard />);

    await screen.findByLabelText(/Tile URL template/);
    expect(screen.queryByText(warning)).toBeNull();
  });
});

describe('Destination explorer settings', () => {
  const publicGazetteer = 'https://gazetteer.surmai.app';
  const overpass = 'https://overpass-api.de/api/interpreter';
  const warning = 'This shares where your trips go';
  const show = async (stored: object | undefined) => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue(stored as never);
    renderSetting(<PlacesExplorerSettingsCard />);
    await screen.findByRole('switch');
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.setSettingsForKey).mockResolvedValue(undefined as never);
  });

  // The second is what a new server stores
  it.each([
    ['nothing is stored', undefined],
    ['nobody chose anything', { enabled: false, overpassUrl: overpass }],
  ])('suggests the public Gazetteer when %s, switched off and with a warning', async (_, stored) => {
    await show(stored);

    expect(await screen.findByDisplayValue(publicGazetteer)).toBeInTheDocument();
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(false);
    expect(api.setSettingsForKey).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.setSettingsForKey).toHaveBeenCalledWith(
        'places_explorer',
        expect.objectContaining({ enabled: true, source: 'gazetteer', gazetteerUrl: publicGazetteer })
      )
    );
  });

  it.each([
    ['it is in use from before there was a choice', { enabled: true, overpassUrl: overpass }, overpass],
    [
      'it is a server of their own',
      { enabled: false, overpassUrl: 'https://o.example.org/api' },
      'https://o.example.org/api',
    ],
    ['it was chosen', { enabled: false, source: 'overpass', overpassUrl: overpass }, overpass],
  ])('stays with Overpass when %s', async (_, stored, address) => {
    await show(stored);

    expect(await screen.findByDisplayValue(address)).toBeInTheDocument();
    expect(screen.queryByText(warning)).toBeNull();
  });

  it('shows its options only once it is on', async () => {
    await show({ enabled: false, overpassUrl: overpass });
    const address = await screen.findByDisplayValue(publicGazetteer);
    expect(address).not.toBeVisible();

    await userEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(address).toBeVisible());
  });

  it('can be turned off with an address that is not usable', async () => {
    await show({ enabled: true, source: 'gazetteer', gazetteerUrl: 'not an address' });
    await screen.findByDisplayValue('not an address');

    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.setSettingsForKey).toHaveBeenCalledWith('places_explorer', expect.objectContaining({ enabled: false }))
    );
  });

  describe('the places on the server', () => {
    const gazetteer = { enabled: true, source: 'gazetteer', gazetteerUrl: 'http://gazetteer:8080' };
    const status = { squares: 11, waiting: 0, places: 4, bytes: 840, checked: '2026-06-01T12:00:00Z' };

    it('can be refreshed, and says what is on its way', async () => {
      vi.mocked(api.getPlacesExplorerStatus).mockResolvedValue(status);
      vi.mocked(api.refreshPlacesExplorer).mockResolvedValue({ ...status, waiting: 11 });
      await show(gazetteer);
      expect(await screen.findByText('Everything has arrived')).toBeInTheDocument();
      expect(screen.getByText('Last asked for new places:', { exact: false })).toHaveTextContent(/ago$/);

      await userEvent.click(screen.getByRole('button', { name: 'Refresh places' }));
      expect(await screen.findByText('{{count}} map squares on their way')).toBeInTheDocument();
      expect(api.refreshPlacesExplorer).toHaveBeenCalledOnce();
      expect(api.setSettingsForKey).not.toHaveBeenCalled();
    });

    it('says when a refresh fails', async () => {
      vi.mocked(api.getPlacesExplorerStatus).mockResolvedValue({ ...status, error: 'answered 503' });
      vi.mocked(api.refreshPlacesExplorer).mockRejectedValue(new Error('no'));
      await show(gazetteer);
      expect(await screen.findByText('answered 503')).toBeInTheDocument();
      expect(screen.queryByText('Everything has arrived')).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: 'Refresh places' }));
      await waitFor(() =>
        expect(notifications.showErrorNotification).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Could not refresh the places' })
        )
      );
    });

    it('cannot be refreshed from an Overpass server', async () => {
      vi.mocked(api.getPlacesExplorerStatus).mockResolvedValue(status);
      await show({ enabled: true, source: 'overpass', overpassUrl: overpass });
      expect(await screen.findByText('Everything has arrived')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Refresh places' })).toBeNull();
    });
  });

  it('does not warn about a Gazetteer of their own', async () => {
    await show({ enabled: true, source: 'gazetteer', gazetteerUrl: 'http://gazetteer:8080' });

    const address = await screen.findByDisplayValue('http://gazetteer:8080');
    expect(screen.queryByText(warning)).toBeNull();

    await userEvent.clear(address);
    await userEvent.type(address, `${publicGazetteer}/`);
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /run a Gazetteer of your own/ })).toHaveAttribute(
      'href',
      'https://surmai.app/documentation/configuration/gazetteer'
    );
  });
});

describe('Require verified email', () => {
  const needsMail = () => screen.queryByRole('link', { name: 'Set up the mail server to use this' });
  const show = (smtp: object, userModel: object = {}) => {
    vi.mocked(api.getSmtpSettings).mockResolvedValue(smtp as never);
    renderSetting(<RequireVerifiedEmail userModel={{ authRule: '', ...userModel } as never} refetch={vi.fn()} />);
  };

  it('says why it cannot be turned on without a mail server', async () => {
    show({ enabled: false });
    await waitFor(() => expect(needsMail()).toHaveAttribute('href', '/settings#mail-server'));
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.queryByText(/The mail server is off/)).toBeNull();
  });

  it('can be turned on with one', async () => {
    show({ enabled: true });
    await waitFor(() => expect(screen.getByRole('switch')).toBeEnabled());
    expect(needsMail()).toBeNull();
  });

  it('warns when it is on and the mail server has been turned off since', async () => {
    show({ enabled: false }, { authRule: 'verified = true' });
    expect(await screen.findByText(/The mail server is off/)).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeEnabled();
  });

  it.each(['oidc', 'everyone'])('says that the provider verifies addresses when %s can sign up', async (who) => {
    show({ enabled: true }, { who });
    expect(await screen.findByText(/the provider has to verify the email address/)).toBeInTheDocument();
  });
});

describe('How people sign up and sign in', () => {
  const provider = (name = 'oidc', enabled = true) => ({ enabled, providers: [{ name }] });
  const choice = (name: string) => screen.getByRole('radio', { name });
  const show = (userModel?: { who: string }, passwordLogin = userModel?.who !== 'oidc') =>
    renderSetting(
      <SignupSettings
        userModel={userModel && ({ passwordAuth: { enabled: passwordLogin }, ...userModel } as never)}
        refetch={vi.fn()}
      />
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.setWhoCanSignUp).mockResolvedValue(undefined as never);
  });

  it.each([
    ['Sign-up form only', 'public'],
    ['Sign-up form or OIDC', 'everyone'],
  ])('saves the choice %s', async (label, who) => {
    show({ who: 'administrators', oauth2: provider() } as never);
    expect(choice('Invitation only')).toBeChecked();

    await userEvent.click(screen.getByText(label));

    expect(api.setWhoCanSignUp).toHaveBeenCalledWith(who);
  });

  it('asks before OIDC only turns password login off', async () => {
    show({ who: 'administrators', oauth2: provider() } as never);

    await userEvent.click(screen.getByText('OIDC only'));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.setWhoCanSignUp).not.toHaveBeenCalled();
    expect(choice('Invitation only')).toBeChecked();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByText('OIDC only'));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(api.setWhoCanSignUp).toHaveBeenCalledWith('oidc');
  });

  it.each([
    ['invitations and no password login', 'administrators', false],
    ['OIDC signups and password login', 'oidc', true],
    ['a rule from the dashboard', 'custom', true],
  ])('keeps a setup that is none of the choices: %s', (_, who, passwordLogin) => {
    show({ who, oauth2: provider() } as never, passwordLogin);
    expect(screen.getAllByRole('radio').filter((radio) => (radio as HTMLInputElement).checked)).toEqual([]);
    expect(screen.getByText(/none of the choices above/)).toBeInTheDocument();
    expect(!!screen.queryByText(/Password login is off/)).toBe(!passwordLogin);
  });

  it.each([
    ['is off', provider('oidc', false)],
    ['has no provider', { enabled: true, providers: [] }],
  ])('does not offer OIDC while it %s', (_, oauth2) => {
    show({ who: 'administrators', oauth2 } as never);
    expect(choice('OIDC only')).toBeDisabled();
    expect(choice('Sign-up form or OIDC')).toBeDisabled();
    expect(choice('Sign-up form only')).toBeEnabled();
    expect(screen.getByRole('link', { name: /Set up OIDC/ })).toHaveAttribute('href', '/settings#oidc');
  });

  it.each([true, false])('says that OIDC makes no accounts with public signup, if OIDC is on: %s', (enabled) => {
    show({ who: 'public', oauth2: provider('oidc', enabled) } as never);
    expect(!!screen.queryByText(/OIDC only signs in people/)).toBe(enabled);
  });

  it('says so when OIDC was chosen and turned off since', () => {
    show({ who: 'oidc', oauth2: provider('oidc', false) } as never);
    expect(choice('OIDC only')).toBeChecked();
    expect(screen.getByText(/only administrators can sign in/)).toBeInTheDocument();
  });

  it('warns about a provider where anyone can have an account', () => {
    const warning = () => screen.queryByText(/Anyone who can sign in with/);
    const { unmount } = show({ who: 'oidc', oauth2: provider('google') } as never);
    expect(warning()).not.toBeNull();
    unmount();

    show({ who: 'oidc', oauth2: provider('oidc') } as never);
    expect(warning()).toBeNull();
  });

  it.each([
    [true, 'signup is public', { who: 'public', authRule: '' }],
    [true, 'signup is public and through OIDC', { who: 'everyone', authRule: '' }],
    [false, 'verified email is required', { who: 'everyone', authRule: 'verified = true' }],
    [false, 'signup is not public', { who: 'administrators', authRule: '' }],
    [false, 'the settings are still loading', undefined],
  ])('warns about unverified addresses: %s when %s', (warns, _, userModel) => {
    show(userModel as never);
    expect(!!screen.queryByText(/Anyone can sign up with someone else/)).toBe(warns);
  });

  it('puts warnings above the explanation', () => {
    show({ who: 'public', authRule: '' } as never);
    const [first, second] = screen.getAllByRole('alert');
    expect(first).toHaveTextContent(/someone else/);
    expect(second).toHaveTextContent(/Anyone who can open this site/);
  });
});
