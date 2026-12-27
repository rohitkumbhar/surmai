import { createECDH, randomBytes } from 'node:crypto';

import { unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

const mockServices = process.env.MOCK_SERVICES_URL || 'http://127.0.0.1:8099';

/**
 * The admin settings forms are populated from a query inside an effect, and
 * each section is revealed by a useDisclosure whose initial state is read
 * before that query has resolved. These tests reopen the page with settings
 * already saved, which is the case that breaks when those two get out of step:
 * the values are there, but the form shows nothing.
 */
// These settings are single records shared by the whole instance, not per
// user, so these tests cannot run alongside each other or leave changes behind
// for the rest of the suite. For the same reason playwright.config.ts runs
// this file in chromium only: firefox would run it at the same time.
test.describe.configure({ mode: 'serial' });

test.describe('Settings', () => {
  const changed = ['openai_endpoint_config', 'flight_info_provider', 'email_sync_config'];
  const original: Record<string, Record<string, unknown>> = {};

  test.beforeEach(async ({ api }) => {
    for (const key of changed) {
      if (!original[key]) {
        original[key] = await api.readSetting(key);
      }
    }
  });

  test.afterAll(async ({ playwright, baseURL }) => {
    // Put the suite's settings back, since other specs rely on them pointing
    // at the mock services.
    const context = await playwright.request.newContext({ baseURL });
    const { SurmaiApi } = await import('@tests/e2e/fixtures/api');
    const { superuser } = await import('@tests/e2e/fixtures/test');
    const api = await SurmaiApi.asSuperuser(context, superuser.email, superuser.password);
    for (const [key, value] of Object.entries(original)) {
      await api.writeSetting(key, value);
    }
    await context.dispose();
  });
  test('the assistant settings show the saved endpoint', async ({ page, user, api, signInAsSuperuser }) => {
    await api.writeSetting('openai_endpoint_config', {
      enabled: true,
      endpoint: 'https://ai.example.com/v1',
      apiKey: 'saved-key',
      model: 'saved-model',
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'AI provider', exact: true }).click();

    await expect(page.getByLabel('Endpoint')).toHaveValue('https://ai.example.com/v1');
    await expect(page.getByLabel('Model')).toHaveValue('saved-model');
  });

  test('the flight provider settings show the saved provider', async ({ page, user, api, signInAsSuperuser }) => {
    await api.writeSetting('flight_info_provider', {
      enabled: true,
      provider: 'flightaware',
      apiKey: 'saved-flight-key',
      baseUrl: '',
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Flights', exact: true }).click();

    await expect(page.getByLabel('API Key')).toHaveValue('saved-flight-key');
  });

  test('tells people when their flight changes, once that is turned on', async ({
    page,
    request,
    user,
    api,
    createTrip,
    signInAsSuperuser,
  }) => {
    // The job waits between lookups, so flights left by a run that failed would delay this one
    const left = await api.listRecords('transportations', { filter: 'metadata.flightNumber ~ "ZZ%"' });
    for (const flight of left.items) {
      await api.deleteRecord('transportations', String(flight.id));
    }
    await api.writeSetting('flight_info_provider', {
      enabled: true,
      provider: 'flightaware',
      apiKey: 'saved-flight-key',
      baseUrl: `${mockServices}/aeroapi`,
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Flights', exact: true }).click();
    // By keyboard: the card is still sliding open, and a click could land where the switch no longer is
    await page.getByRole('switch', { name: 'Tell people when their flight changes' }).press('Space');
    await expect(page.getByLabel('Lookups a month')).toHaveValue('900');
    await expect(page.getByText(/\d+ used this month/)).toBeVisible();
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect
      .poll(() => api.readSetting('flight_info_provider'))
      .toMatchObject({ alerts: true, monthlyLookups: 900, baseUrl: `${mockServices}/aeroapi` });

    // A phone of the user, and a flight of theirs in three hours that is late
    const phone = createECDH('prime256v1');
    const registered = await request.post('/api/surmai/push/devices', {
      headers: { Authorization: user.token },
      data: {
        endpoint: `${mockServices}/push/${unique()}`,
        keys: { p256dh: phone.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
        label: 'Phone',
        muted: [],
      },
    });
    expect(registered.ok()).toBe(true);
    const minutes = (from: Date, count: number) => new Date(from.getTime() + count * 60_000);
    const leaves = minutes(new Date(), 180);
    leaves.setUTCSeconds(0, 0);
    const airport = (code: string) => ({ code_iata: code, timezone: 'UTC' });
    const number = `ZZ${Math.floor(Math.random() * 1_000_000)}`;
    await request.put(`${mockServices}/aeroapi/flights/${number}`, {
      data: {
        scheduled_out: leaves.toISOString(),
        estimated_out: minutes(leaves, 45).toISOString(),
        departure_delay: 45 * 60,
        gate_origin: 'B12',
        terminal_origin: '2',
        origin: airport('KEF'),
        destination: airport('LHR'),
      },
    });
    const trip = await createTrip({ name: 'Home from Iceland' });
    const stored = (date: Date) => date.toISOString().replace('T', ' ');
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'flight',
      origin: 'KEF',
      destination: 'LHR',
      departureTime: stored(leaves),
      arrivalTime: stored(minutes(leaves, 180)),
      departureTimezone: 'UTC',
      arrivalTimezone: 'UTC',
      metadata: {
        flightNumber: number,
        origin: { iataCode: 'KEF', timezone: 'UTC' },
        destination: { iataCode: 'LHR', timezone: 'UTC' },
      },
    });

    await expect
      .poll(
        async () => {
          await api.runJob('FollowFlightsJob');
          const filter = `userId="${user.id}" && kind="flight_delayed"`;
          return (await api.listRecords('notifications', { filter })).totalItems;
        },
        { timeout: 40_000 }
      )
      .toBe(1);

    await page.goto('/profile#notifications');
    await page.getByRole('button', { name: new RegExp(`${number} KEF → LHR is delayed`) }).click();
    const clock = (date: Date) =>
      date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).replace('\u202f', ' ');
    await expect(
      page.getByText(`Leaves ${clock(minutes(leaves, 45))} instead of ${clock(leaves)} · Gate B12 · Terminal 2`)
    ).toBeVisible();
    await page.getByRole('link', { name: 'Open trip' }).click();
    await expect(page.locator('#app-header').getByText('Home from Iceland')).toBeVisible();
    await api.deleteRecord('trips', trip.id);
  });

  test('the booking import settings show the saved mailbox', async ({ page, user, api, signInAsSuperuser }) => {
    await api.writeSetting('email_sync_config', {
      enabled: true,
      imapHost: 'imap.example.com',
      imapPort: 993,
      imapUser: 'inbox@example.com',
      imapPassword: 'saved-password',
      filterEmailAddress: 'bookings@example.com',
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Email import', exact: true }).click();

    await expect(page.getByLabel('IMAP Host')).toHaveValue('imap.example.com');
  });

  test('email import waits for the AI provider', async ({ page, user, api, signInAsSuperuser }) => {
    const provider = { endpoint: 'https://ai.example.com/v1', apiKey: 'saved-key', model: 'saved-model' };
    await api.writeSetting('openai_endpoint_config', { ...provider, enabled: false });
    await api.writeSetting('email_sync_config', { enabled: false });

    await signInAsSuperuser(page, user);
    await page.goto('/settings#email-import');
    const toggle = page.getByRole('switch', { name: 'Import Bookings From Email' });
    await expect(page.getByText('Set up the AI provider first')).toBeVisible();
    await expect(toggle).toBeDisabled();

    // The way out of it: turn the provider on, and come back
    await page.getByRole('link', { name: 'Open the AI provider' }).click();
    await page.getByRole('switch', { name: 'Enable the AI provider' }).press('Space');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('link', { name: 'Email import', exact: true }).click();
    await expect(toggle).toBeEnabled();
    await expect(page.getByText('Set up the AI provider first')).toBeHidden();
  });

  test('the explorer settings show where places come from and how many there are', async ({
    page,
    user,
    api,
    createTrip,
    signInAsSuperuser,
  }) => {
    await createTrip({
      name: 'Paris for the status',
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await signInAsSuperuser(page, user);
    // The explorer had a section of its own, and links to it open the one it shares with the maps
    await page.goto('/settings#explorer');
    await expect(page.getByRole('heading', { name: 'Maps & explorer', exact: true })).toBeVisible();
    await expect(page.getByTestId('map-settings')).toBeVisible();
    await expect(page.getByLabel('Gazetteer address')).toHaveValue(`${mockServices}/gazetteer`);
    const status = page.getByTestId('places-explorer-status');
    await expect(status).toContainText(/[1-9]\d* places around the destinations/);
    await expect(status).toContainText('from: planet');
    await expect(status).toContainText('Last asked for new places:');

    // Refreshing fetches everything again, and nothing is lost by it
    const refreshed = page.waitForResponse('**/api/surmai/settings/places-explorer/refresh');
    await status.getByRole('button', { name: 'Refresh places' }).click();
    expect((await (await refreshed).json()).waiting).toBeGreaterThan(0);
    await expect(status).toContainText('Everything has arrived', { timeout: 20_000 });
    await expect(status).toContainText(/[1-9]\d* places around the destinations/);

    // The options are there only while the explorer is on. Nothing is saved, as other specs use it
    const card = page.getByTestId('places-explorer-settings');
    const toggle = card.getByRole('switch');
    await toggle.press('Space');
    await expect(page.getByLabel('Gazetteer address')).toBeHidden();
    await expect(card.getByRole('button', { name: 'Save' })).toBeVisible();
    await toggle.press('Space');
    await expect(page.getByLabel('Gazetteer address')).toBeVisible();

    // An address is needed for the source that is chosen, and only for that one
    await page.getByLabel('Gazetteer address').fill('gazetteer');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Use an http(s) address')).toBeVisible();
    expect(await api.readSetting('places_explorer')).toMatchObject({ gazetteerUrl: `${mockServices}/gazetteer` });
  });

  test('a link to the old Integrations section still opens one of its parts', async ({
    page,
    user,
    signInAsSuperuser,
  }) => {
    await signInAsSuperuser(page, user);
    await page.goto('/settings#integrations');
    await expect(page.getByRole('heading', { name: 'Flights', exact: true })).toBeVisible();
  });

  test('photos can come from another Immich server', async ({ page, user, api, signInAsSuperuser }) => {
    // The first one stays in place throughout, because other specs use it at the same time
    const before = await api.readSetting('immich');
    try {
      await signInAsSuperuser(page, user);
      await page.goto('/settings#photos');
      const settings = page.getByTestId('immich-settings');
      await expect(settings.getByLabel('Address in the links')).toHaveValue(mockServices);
      await settings.getByRole('button', { name: 'Add server' }).click();

      await settings.getByLabel('Address in the links').last().fill('photos.example.com/share');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(settings.getByText(/Use an address such as/)).toBeVisible();
      expect(await api.readSetting('immich')).toEqual(before);

      await settings.getByLabel('Address in the links').last().fill('https://photos.example.com/');
      await settings.getByLabel('Address for Surmai').last().fill(mockServices);
      await settings.getByRole('button', { name: 'Check the connection' }).last().click();
      await expect(settings.getByText('Connected to Immich 4.0.1.')).toBeVisible();
      await page.getByRole('button', { name: 'Save' }).click();
      await expect
        .poll(() => api.readSetting('immich'))
        .toEqual({
          mode: 'listed',
          servers: [
            { url: mockServices, internalUrl: '' },
            { url: 'https://photos.example.com', internalUrl: mockServices },
          ],
        });

      await page.reload();
      await expect(settings.getByLabel('Address in the links').last()).toHaveValue('https://photos.example.com');
    } finally {
      await api.writeSetting('immich', before);
    }
  });

  test('the explorer is listed where it is off, to be turned on', async ({ page, user, signInAsSuperuser }) => {
    await page.route('**/site-settings.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), placesExplorerEnabled: false } });
    });
    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await expect(page.getByRole('link', { name: 'Maps & explorer' })).toBeVisible();
  });

  // The mail settings live in PocketBase's own settings rather than a record,
  // and their section is revealed by the same pattern.
  test('the mail settings show the saved host', async ({ page, user, api, signInAsSuperuser }) => {
    const before = (await api.readInstanceSettings()).smtp;

    try {
      await api.writeInstanceSettings({
        smtp: { enabled: true, host: 'smtp.example.com', port: 587, username: 'mailer', tls: true },
      });

      await signInAsSuperuser(page, user);
      await page.goto('/settings');
      await page.getByRole('link', { name: 'Sign-in & email', exact: true }).click();

      // these inputs are required, so their accessible name carries the
      // asterisk; the name attribute is unambiguous
      await expect(page.locator('input[name="host"]')).toHaveValue('smtp.example.com');
      await expect(page.locator('input[name="port"]')).toHaveValue('587');
    } finally {
      await api.writeInstanceSettings({ smtp: before });
    }
  });

  test('a disabled setting still shows what was saved', async ({ page, user, api, signInAsSuperuser }) => {
    // Turning a section off must not lose the values behind it: reopening the
    // page and saving again would otherwise write blanks over them.
    await api.writeSetting('openai_endpoint_config', {
      enabled: false,
      endpoint: 'https://ai.example.com/v1',
      apiKey: 'saved-key',
      model: 'saved-model',
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'AI provider', exact: true }).click();

    await expect(page.getByLabel('Endpoint')).toHaveValue('https://ai.example.com/v1');
  });

  test('sends a test prompt to the configured model and shows the reply', async ({
    page,
    user,
    api,
    signInAsSuperuser,
  }) => {
    // The tests above leave the endpoint pointing at a made up host, so put
    // it back on the mock before asking it anything.
    await api.writeSetting('openai_endpoint_config', {
      enabled: true,
      endpoint: `${process.env.MOCK_SERVICES_URL || 'http://127.0.0.1:8099'}/openai`,
      apiKey: 'mock-key',
      model: 'mock-model',
    });

    await signInAsSuperuser(page, user);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'AI provider', exact: true }).click();

    await page.getByRole('button', { name: 'Test Prompt' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Test Prompt' }).fill('Are you there?');
    await dialog.getByRole('button', { name: 'Submit' }).click();

    // The stub stands in for the model; nothing leaves the machine. This test
    // lives here rather than with the other admin specs because the endpoint
    // it uses is an instance-wide setting that this file rewrites.
    await expect(dialog.getByText('The assistant is reachable.')).toBeVisible();
  });
});
