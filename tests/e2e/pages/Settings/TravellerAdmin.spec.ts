import { unique } from '@tests/e2e/fixtures/api';
import { authStoreKey, expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

/** Opens the list of every traveler and narrows it to this test's own. */
const openTravellers = async (page: Page, query: string) => {
  await page.goto('/settings#travellers');
  await page.getByRole('searchbox', { name: 'Search travelers' }).fill(query);
};

const row = (page: Page, email: string) =>
  page.getByRole('list', { name: 'Travelers' }).getByRole('listitem').filter({ hasText: email });

test.describe('Traveler administration', () => {
  test('merges two profiles of one person into the one to keep', async ({
    page,
    user,
    createUser,
    signInAsSuperuser,
    api,
    createTrip,
  }) => {
    const name = `Ada ${unique()}`;
    const other = await createUser('organizer');
    const kept = await api.createTravellerProfile(user, { legalName: name, email: user.email });
    const copy = await api.createTravellerProfile(other, {
      legalName: name,
      passports: [{ id: 'passport0000001', number: 'X1234567', issuingCountry: 'PT' }],
    });
    const trip = await createTrip({ travellers: [kept.id as string, copy.id as string] }, other);
    const theirs = await createTrip({ travellers: [copy.id as string] }, other);
    const expense = await api.createRecord('trip_expenses', {
      trip: trip.id,
      name: 'Dinner',
      cost: { value: 50, currency: 'EUR' },
      splits: [
        { travellerId: kept.id, amount: 30 },
        { travellerId: copy.id, amount: 20 },
      ],
    });

    await signInAsSuperuser(page, user);
    await openTravellers(page, name);

    await expect(row(page, user.email).getByText('Possible duplicate')).toBeVisible();
    await expect(row(page, copy.email as string).getByText('2 trips')).toBeVisible();
    await row(page, user.email).getByRole('checkbox').check();
    await expect(page.getByRole('button', { name: 'Merge…' })).toBeDisabled();
    await row(page, copy.email as string).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Merge…' }).click();

    const dialog = page.getByRole('dialog');
    // The one whose traveler has an account is suggested
    await expect(dialog.getByRole('radio').and(page.locator(':checked'))).toHaveAccessibleDescription(
      new RegExp(user.email)
    );
    await expect(dialog.getByRole('region', { name: 'The merged profile' })).toContainText('•••• 4567');
    // They could only read the first trip until now, and never the other profile's passport
    await expect(dialog).toContainText(`Will be able to view ${theirs.name}`);
    await expect(dialog).toContainText(
      `Will see the passports, IDs and documents from ${name} (${copy.email})`
    );
    await expect(dialog).toContainText('Becomes a manager');

    await dialog.getByRole('button', { name: 'Merge travelers' }).click();

    await expect(page.getByText('Travelers merged')).toBeVisible();
    await expect(row(page, user.email).getByText('2 trips')).toBeVisible();
    await expect(row(page, copy.email as string)).toHaveCount(0);

    const trips = await api.listRecords('trips', { filter: `id="${trip.id}" || id="${theirs.id}"` });
    expect(trips.items.map((item) => item.travellers)).toEqual([[kept.id], [kept.id]]);
    const [saved] = (await api.listRecords('trip_expenses', { filter: `id="${expense.id}"` })).items;
    expect(saved.splits).toEqual([{ travellerId: kept.id, amount: 50 }]);
    expect((await api.listRecords('traveller_profiles', { filter: `id="${copy.id}"` })).totalItems).toBe(0);
  });

  test('deletes a profile and takes it off its trips', async ({
    page,
    user,
    signInAsSuperuser,
    api,
    createTrip,
    createUser,
  }) => {
    const other = await createUser('organizer');
    const profile = await api.createTravellerProfile(other, { legalName: `Gone ${unique()}` });
    const trip = await createTrip({ travellers: [profile.id as string] }, other);

    await signInAsSuperuser(page, user);
    await openTravellers(page, profile.legalName as string);
    await row(page, profile.email as string).getByRole('button', { name: 'Delete' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(`They are taken off ${trip.name}`);
    await expect(dialog).toContainText('Will no longer see this traveler');
    await dialog.getByRole('button', { name: 'Delete traveler' }).click();

    await expect(page.getByText('Traveler deleted')).toBeVisible();
    await expect(row(page, profile.email as string)).toHaveCount(0);
    const [saved] = (await api.listRecords('trips', { filter: `id="${trip.id}"` })).items;
    expect(saved.travellers).toEqual([]);
  });

  test('does not delete someone who has a share in an expense', async ({
    page,
    user,
    signInAsSuperuser,
    api,
    createTrip,
  }) => {
    const profile = await api.createTravellerProfile(user, { legalName: `Owing ${unique()}` });
    const trip = await createTrip({ travellers: [profile.id as string] });
    await api.createRecord('trip_expenses', {
      trip: trip.id,
      name: 'Boat rental',
      cost: { value: 50, currency: 'EUR' },
      splits: [{ travellerId: profile.id, amount: 50 }],
    });

    await signInAsSuperuser(page, user);
    await openTravellers(page, profile.legalName as string);
    await row(page, profile.email as string).getByRole('button', { name: 'Delete' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(`Boat rental (${trip.name})`);
    await expect(dialog.getByRole('button', { name: 'Delete traveler' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(row(page, profile.email as string)).toBeVisible();
  });

  test('keeps everyone else out', async ({ browser, user, request, api }) => {
    const profile = await api.createTravellerProfile(user, { legalName: `Private ${unique()}` });
    const route = '/api/surmai/settings/travellers';
    const headers = { Authorization: user.token };

    // Not even for a profile of their own
    expect((await request.get(route, { headers })).status()).toBe(403);
    expect((await request.delete(`${route}/${profile.id}?version=x`, { headers })).status()).toBe(403);
    expect((await request.post(`${route}/merge`, { headers, data: { keep: profile.id, remove: [] } })).status()).toBe(
      403
    );

    // The signIn fixture signs in again on every load, which would undo being signed out here
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto('/login');
    await page.evaluate(
      ([key, session]) => window.localStorage.setItem(key, session),
      [authStoreKey, JSON.stringify({ token: user.token, record: user.record })]
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Upcoming Trips' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);

    // Typing the address of the settings signs them out rather than showing anything
    await page.goto('/settings#travellers');
    await expect(page).toHaveURL(/\/login/);
    await context.close();
    expect((await api.listRecords('traveller_profiles', { filter: `id="${profile.id}"` })).totalItems).toBe(1);
  });
});
