import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

import type { Page } from '@playwright/test';

/** Opens a trip and waits until the device has a copy of it to fall back on. */
const openSavedTrip = async (page: Page, tripId: string) => {
  await page.goto(`/trips/${tripId}`);
  await expect(page.getByText(/Available offline/)).toBeVisible();
  await page.getByRole('tab', { name: 'Expenses' }).click();
};

const header = (page: Page) => page.getByRole('banner');

test.describe('Offline changes', () => {
  test('logs an expense offline and sends it once the server is back', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip();
    await signIn(page, user);
    await openSavedTrip(page, trip.id);

    await context.setOffline(true);
    await expect(header(page).getByText('Offline')).toBeVisible();

    await page.getByRole('button', { name: 'Add Expense' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Street food');
    await dialog.getByLabel('Amount').fill('12');
    await dialog.getByRole('button', { name: 'Save' }).click();

    const card = page.locator('.mantine-Card-root', { hasText: 'Street food' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Not synced')).toBeVisible();
    await expect(header(page).getByText('Offline · 1 change waiting')).toBeVisible();
    // the totals are the server's, so they say what they leave out
    const totalsNotice = page.getByText("don't include 1 expense change saved on this device");
    await expect(totalsNotice).toBeVisible();

    const before = await api.listRecords('trip_expenses', { filter: `trip="${trip.id}"` });
    expect(before.totalItems).toBe(0);

    const synced = page.waitForResponse(
      (response) => response.url().endsWith(`/api/surmai/trip/${trip.id}/sync`) && response.ok()
    );
    await context.setOffline(false);
    await synced;

    await expect(card.getByText('Not synced')).toBeHidden();
    await expect(header(page).getByText(/change waiting|Offline/)).toBeHidden();
    await expect(totalsNotice).toBeHidden();
    await expect(card).toBeVisible();

    const after = await api.listRecords('trip_expenses', { filter: `trip="${trip.id}"` });
    expect(after.items).toHaveLength(1);
    expect(after.items[0]).toMatchObject({ name: 'Street food', cost: { value: 12 } });
  });

  test('asks which version to keep when someone else changed the same expense', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip();
    const expense = await api.createRecord('trip_expenses', {
      trip: trip.id,
      name: 'Taxi',
      cost: { value: 20, currency: 'USD' },
      occurredOn: isoDay(1),
      category: 'transportation',
    });

    await signIn(page, user);
    await openSavedTrip(page, trip.id);
    await expect(page.getByText('Taxi')).toBeVisible();

    await context.setOffline(true);
    await expect(header(page).getByText('Offline')).toBeVisible();

    await page.getByRole('button', { name: 'Edit Expense' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Taxi to the hotel');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Taxi to the hotel')).toBeVisible();

    // Meanwhile someone with a connection renames it too
    await api.updateRecord('trip_expenses', expense.id as string, { name: 'Airport taxi' });

    await context.setOffline(false);
    const conflicts = header(page).getByRole('button', { name: 'Changes to review' });
    await expect(conflicts).toHaveText('1 conflict');

    // Nothing was overwritten
    const server = await api.listRecords('trip_expenses', { filter: `trip="${trip.id}"` });
    expect(server.items[0]).toMatchObject({ name: 'Airport taxi' });

    await conflicts.click();
    const review = page.getByRole('dialog', { name: 'Changes to review' });
    const conflict = review.getByTestId('conflict');
    await expect(conflict.getByRole('cell', { name: 'Taxi to the hotel' })).toBeVisible();
    await expect(conflict.getByRole('cell', { name: 'Airport taxi' })).toBeVisible();

    const resent = page.waitForResponse(
      (response) => response.url().endsWith(`/api/surmai/trip/${trip.id}/sync`) && response.ok()
    );
    await conflict.getByRole('button', { name: 'Keep mine' }).click();
    await resent;
    await expect(review.getByText('Nothing left to review.')).toBeVisible();

    await expect
      .poll(async () => (await api.listRecords('trip_expenses', { filter: `trip="${trip.id}"` })).items[0].name)
      .toBe('Taxi to the hotel');
  });

  test('shows traveller profiles offline but does not offer to edit them', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const ada = await api.createTravellerProfile(user, { legalName: 'Ada Lovelace' });
    const trip = await createTrip({ travellers: [ada.id as string] });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await expect(page.getByText(/Available offline/)).toBeVisible();

    await context.setOffline(true);
    await expect(header(page).getByText('Offline')).toBeVisible();

    await new ViewTripPage(page).openAccordionSection('Basic Information');
    await page.getByText('Ada Lovelace').click();
    const profile = page.getByRole('dialog', { name: 'Traveler Profile' });
    await expect(profile.getByText('Ada Lovelace')).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Edit' })).toBeDisabled();
    await expect(profile.getByText('Needs a connection to your server')).toBeVisible();

    await context.setOffline(false);
    await expect(header(page).getByText('Offline')).toBeHidden();
    await expect(profile.getByRole('button', { name: 'Edit' })).toBeEnabled();
  });
});
