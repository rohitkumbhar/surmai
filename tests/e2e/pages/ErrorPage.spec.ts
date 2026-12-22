import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

const failTrip = (page: Page, tripId: string) =>
  // 400 is not retried by the api layer as a lost connection would be
  page.route(`**/api/collections/trips/records/${tripId}*`, (route) =>
    route.fulfill({ status: 400, json: { status: 400, message: 'Broken', data: {} } })
  );

test.describe('The error page', () => {
  test.beforeEach(async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: 'Broken Trip' });
    await failTrip(page, trip.id);
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    // Shown once the retries of the failed request are over
    await expect(page.getByText('Something bad just happened...')).toBeVisible({ timeout: 20000 });
  });

  test('refreshes the page from its button', async ({ page }) => {
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Refresh the page' }).click();

    await expect(page.locator('#app-header').getByText('Broken Trip')).toBeVisible();
  });

  test('goes away when another page is opened from the navigation', async ({ page }) => {
    await page.getByRole('button', { name: 'Travel Board', exact: true }).click();

    await expect(page).toHaveURL(/travel-board/);
    await expect(page.getByText('Something bad just happened...')).toBeHidden();
    await expect(page.locator('#app-header').getByText('Travel Board')).toBeVisible();

    await page.goBack();
    await expect(page.getByText('Something bad just happened...')).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByText('Something bad just happened...')).toBeHidden();
    await expect(page.getByText('Broken Trip').first()).toBeVisible();
  });
});

test('the not found page goes home from its button', async ({ page, user, createTrip, signIn }) => {
  await createTrip({ name: 'Findable Trip' });
  await signIn(page, user);
  await page.goto('/trips/nosuchtripid123');

  await page.getByRole('button', { name: 'Take me back to home page' }).click({ timeout: 20000 });

  await expect(page.getByText('Findable Trip').first()).toBeVisible();
});
