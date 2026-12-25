import { lowContrast, namelessControls } from '@tests/e2e/fixtures/a11y';
import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { SeededUser, SurmaiApi } from '@tests/e2e/fixtures/api';

const paris = { id: 'pl-paris', name: 'Paris', countryName: 'France', latitude: '48.8566', longitude: '2.3522' };

/** A trip with something in every section, and a flight for the card on the home page. */
const fill = async (api: SurmaiApi, trip: { id: string }) => {
  const airport = (id: string, iataCode: string) => ({ id, name: `Airport ${iataCode}`, iataCode });
  await api.createRecord('transportations', {
    trip: trip.id,
    type: 'flight',
    origin: 'JFK',
    destination: 'CDG',
    departureTime: isoDay(3),
    arrivalTime: isoDay(4),
    metadata: { origin: airport('a', 'JFK'), destination: airport('b', 'CDG'), provider: { name: 'Air France' } },
  });
  await api.createRecord('lodgings', {
    trip: trip.id,
    type: 'hotel',
    name: 'Hotel Lutetia',
    address: '45 Boulevard Raspail',
    startDate: isoDay(4),
    endDate: isoDay(8),
  });
  await api.createRecord('activities', {
    trip: trip.id,
    name: 'Louvre',
    address: 'Rue de Rivoli',
    startDate: isoDay(5),
    endDate: isoDay(5),
  });
  await api.createRecord('trip_expenses', {
    trip: trip.id,
    name: 'Taxi',
    cost: { value: 20, currency: 'USD' },
    occurredOn: isoDay(3),
    category: 'transportation',
  });
};

const prefer = async (api: SurmaiApi, user: SeededUser, preferences: Record<string, unknown>) => {
  await api.updateRecord('users', user.id, preferences);
  Object.assign(user.record, preferences);
};

test.describe('Accessibility', () => {
  // The first is the default, the second the lightest and so the hardest to read
  for (const colorScheme of ['blueGray', 'caribbean']) {
    for (const websiteAppearance of ['light', 'dark'] as const) {
      test(`text is readable and controls have names (${colorScheme}, ${websiteAppearance})`, async ({
        page,
        api,
        user,
        createTrip,
        signIn,
      }) => {
        const trip = await createTrip({ startDate: isoDay(3), endDate: isoDay(8), destinations: [paris] });
        await fill(api, trip);
        await prefer(api, user, { colorScheme, websiteAppearance });
        await signIn(page, user);
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: websiteAppearance });

        const pages: [string, string][] = [
          ['/', 'Air France'],
          ['/travel-board', 'Countries'],
          ['/trips/create', 'Basic Information'],
          ['/travellers', 'Travelers'],
          ['/profile', 'Text size'],
          [`/trips/${trip.id}`, 'Hotel Lutetia'],
          [`/trips/${trip.id}#itinerary`, 'Louvre'],
          [`/trips/${trip.id}#expenses`, 'Taxi'],
        ];
        for (const [address, text] of pages) {
          await page.goto('about:blank');
          await page.goto(address);
          await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
          // The theme follows once the user has loaded
          await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', websiteAppearance);
          await expect.poll(() => lowContrast(page), `low contrast on ${address}`).toEqual([]);
          await expect.poll(() => namelessControls(page), `controls without a name on ${address}`).toEqual([]);
          await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        }
      });
    }
  }

  test('a new page takes the focus and is announced, and the menu can be skipped', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/profile#security');
    await expect(page.getByRole('heading', { level: 1, name: 'User Profile' })).toBeVisible();

    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    // The hash is the open section, so skipping leaves it alone
    await expect(page).toHaveURL(/#security$/);

    await page.getByRole('button', { name: 'Travel Board', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('in travel');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page.getByTestId('page-announcer')).toHaveText('Surmai | Travel Board');
  });

  test('the page says which language it is in', async ({ page, api, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');

    await prefer(api, user, { preferredLanguage: 'de-DE' });
    await signIn(page, user);
    await page.goto('/profile');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE');
  });

  test('single-key shortcuts can be turned off', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/profile');
    const setting = page.getByRole('switch', { name: 'Single-key shortcuts' });
    await expect(setting).toBeChecked();
    await setting.focus();
    await page.keyboard.press('Space');
    await expect(setting).not.toBeChecked();

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('n');
    // Ctrl+K still works, and shows that the page had time to act on the N
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Jump to' })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a form has fields that can be seen, and dates that are read out', async ({
    page,
    api,
    user,
    createTrip,
    signIn,
  }) => {
    const trip = await createTrip({ startDate: isoDay(3), endDate: isoDay(8), destinations: [paris] });
    await fill(api, trip);
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await page
      .getByRole('article', { name: /Louvre/ })
      .getByRole('button', { name: 'Edit' })
      .click();

    const dialog = page.getByRole('dialog');
    await expect.poll(() => lowContrast(page)).toEqual([]);
    await expect(dialog.getByRole('button', { name: /^Start Date: .*\d{4}/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Clear' }).first().click();
    await expect(dialog.getByRole('button', { name: 'Start Date', exact: true })).toBeVisible();
  });

  for (const websiteAppearance of ['light', 'dark'] as const) {
    test(`a wrong field says so in readable red, and the focused one stands out (${websiteAppearance})`, async ({
      page,
      api,
      user,
      signIn,
    }) => {
      await prefer(api, user, { websiteAppearance });
      await signIn(page, user);
      await page.goto('/profile#security');
      await page.getByLabel('Existing Password').fill('old-password-1234');
      await page.getByLabel('New Password', { exact: false }).first().fill('new-password-1234');
      await page.getByLabel('Confirm New Password').fill('something-else');
      await page.getByRole('button', { name: 'Change Password' }).click();
      await expect(page.getByText('Passwords do not match')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', websiteAppearance);
      await expect.poll(() => lowContrast(page)).toEqual([]);

      await page.goto('/profile');
      const name = page.getByRole('textbox', { name: 'Name' });
      const border = () => name.evaluate((field) => getComputedStyle(field).borderTopColor);
      const atRest = await border();
      await name.focus();
      await expect.poll(border).not.toBe(atRest);
    });
  }
});
