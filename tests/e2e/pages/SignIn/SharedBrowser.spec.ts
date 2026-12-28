import { authStoreKey, expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';
import type { SeededUser } from '@tests/e2e/fixtures/api';

/** Signs in once, unlike the fixture, which does it again at every page load. */
const startSession = async (page: Page, user: SeededUser) => {
  await page.goto('/login');
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [authStoreKey, JSON.stringify({ token: user.token, record: user.record })]
  );
};

const signInWithForm = async (page: Page, user: SeededUser) => {
  await page.getByTestId('email').fill(user.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(user.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
};

test.describe('A shared browser', () => {
  test('shows nothing of the last user when their session ended by itself', async ({
    page,
    user,
    createUser,
    createTrip,
  }) => {
    const next = await createUser('next');
    const trip = await createTrip();
    await startSession(page, user);
    await page.goto('/');
    await expect(page.getByText(trip.name).first()).toBeVisible();

    // The server refuses the session from now on, until someone signs in
    await page.route('**/api/collections/users/auth-refresh', (route) =>
      route.fulfill({
        status: 401,
        json: { status: 401, message: 'The request requires valid record authorization token.' },
      })
    );
    await page.getByRole('button', { name: 'Invitations' }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    await page.unroute('**/api/collections/users/auth-refresh');

    // Slow enough to see what is shown before the next user's own trips are there
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/api/collections/trips/records*', async (route) => {
      await held;
      await route.continue();
    });
    await signInWithForm(page, next);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: new RegExp(next.email) })).toBeVisible();
    await expect(page.getByText(trip.name)).toHaveCount(0);
    answer();
  });

  test('leaves a tab when the user signs out in another one', async ({ page, context, user, createTrip }) => {
    const trip = await createTrip();
    await startSession(page, user);
    await page.goto('/');
    await expect(page.getByText(trip.name).first()).toBeVisible();

    const other = await context.newPage();
    await other.goto('/profile');
    await other.getByRole('button', { name: 'Logout' }).first().click();
    await expect(other).toHaveURL(/\/login$/);

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(trip.name)).toHaveCount(0);
  });
});
