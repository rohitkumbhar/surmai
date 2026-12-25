import { unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Opens a traveler from the list beside the details, and returns the details. */
const openTraveller = async (page: Page, legalName: string) => {
  await page
    .getByRole('navigation', { name: 'Travelers' })
    .getByRole('link', { name: new RegExp(escape(legalName)) })
    .click();
  return page.getByRole('article', { name: legalName });
};

test.describe('Traveller profiles', () => {
  test('creates a profile and lists it', async ({ page, user, signIn, apiAs }) => {
    const name = `Ada Lovelace ${unique()}`;

    await signIn(page, user);
    await page.goto('/travellers');

    await page.getByRole('button', { name: 'Add traveler' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Official Name').fill(name);
    await dialog.getByLabel('Email').fill(`${unique()}@example.com`);
    await dialog.getByRole('button', { name: 'Add passport' }).click();
    await dialog.getByLabel('Passport number').fill('X1234567');

    const created = page.waitForResponse(
      (response) =>
        response.url().includes('/api/collections/traveller_profiles/records') &&
        response.request().method() === 'POST' &&
        response.ok()
    );
    await dialog.getByRole('button', { name: 'Save' }).click();
    await created;

    // the new traveler opens
    await expect(page.getByRole('heading', { name })).toBeVisible();

    const profiles = await apiAs(user).listRecords('traveller_profiles', { filter: `legalName="${name}"` });
    expect(profiles.totalItems).toBe(1);
    expect((profiles.items[0].passports as { number: string }[]).map((passport) => passport.number)).toEqual([
      'X1234567',
    ]);
  });

  test('renames a profile', async ({ page, user, signIn, api }) => {
    await api.createTravellerProfile(user, { legalName: 'Grace Hopper' });

    await signIn(page, user);
    await page.goto('/travellers');
    const traveller = await openTraveller(page, 'Grace Hopper');
    await traveller.getByRole('button', { name: 'Edit', exact: true }).first().click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Official Name').fill('Rear Admiral Hopper');

    const updated = page.waitForResponse(
      (response) =>
        response.url().includes('/api/collections/traveller_profiles/records') &&
        response.request().method() === 'PATCH' &&
        response.ok()
    );
    await dialog.getByRole('button', { name: 'Save' }).click();
    await updated;

    await expect(page.getByRole('heading', { name: 'Rear Admiral Hopper' })).toBeVisible();
  });

  test('lets a manager rename a profile but not change its email', async ({ page, user, signIn, api }) => {
    const owner = await api.createUser(`${unique()}@example.com`);
    const legalName = `Managed ${unique()}`;
    await api.createTravellerProfile(owner, { legalName, managers: [user.record.id] });

    await signIn(page, user);
    await page.goto('/travellers');
    await (await openTraveller(page, legalName)).getByRole('button', { name: 'Edit', exact: true }).first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Email')).not.toBeEditable();
    await dialog.getByLabel('Official Name').fill(`${legalName} renamed`);
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByRole('heading', { name: `${legalName} renamed` })).toBeVisible();
  });

  test('lets the owner take a manager off a profile, but not the manager', async ({
    page,
    user,
    signIn,
    api,
    apiAs,
  }) => {
    const manager = await api.createUser(`${unique()}@example.com`);
    const other = await api.createUser(`${unique()}@example.com`);
    const legalName = `Shared ${unique()}`;
    const profile = await api.createTravellerProfile(user, { legalName, managers: [manager.record.id, other.record.id] });
    const managers = async () =>
      (await apiAs(user).listRecords('traveller_profiles', { filter: `id="${profile.id}"` })).items[0].managers;

    await signIn(page, manager);
    await page.goto('/travellers');
    const asManager = await openTraveller(page, legalName);
    await expect(asManager.getByText(other.email)).toBeVisible();
    await expect(asManager.getByRole('button', { name: /as a manager/ })).toHaveCount(0);

    await signIn(page, user);
    await page.goto('/travellers');
    const row = await openTraveller(page, legalName);
    await row.getByRole('button', { name: `Remove ${manager.email} as a manager` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(row.getByText(manager.email)).toHaveCount(0);
    await expect(row.getByText(other.email)).toBeVisible();
    expect(await managers()).toEqual([other.record.id]);
  });

  test('opens a file of a profile, from the profile and from a trip', async ({
    page,
    user,
    signIn,
    api,
    createTrip,
    request,
  }) => {
    const legalName = `Has a scan ${unique()}`;
    const profile = await api.createTravellerProfile(user, { legalName });
    const trip = await createTrip({ travellers: [profile.id as string] });
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/v37fwAJ+wP9BUNFygAAAABJRU5ErkJggg==',
      'base64'
    );
    const uploaded = await request.patch(`/api/collections/traveller_profiles/records/${profile.id}`, {
      headers: { Authorization: user.token },
      multipart: { attachments: { name: 'passport.png', mimeType: 'image/png', buffer: png } },
    });
    expect(uploaded.ok()).toBe(true);
    const picture = page.getByRole('dialog').getByRole('img', { name: /^passport/ });
    const isLoaded = () => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

    await signIn(page, user);
    await page.goto('/travellers');
    await (await openTraveller(page, legalName)).getByRole('button', { name: /^passport.*png$/ }).click();
    await expect.poll(isLoaded).toBe(true);

    await page.goto(`/trips/${trip.id}`);
    await page.getByRole('button', { name: new RegExp(legalName) }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^passport.*png$/ }).click();
    await expect(picture).toBeVisible();
    await expect.poll(isLoaded).toBe(true);
    // On top of the profile it was opened from
    await picture.click({ trial: true });
  });

  test('deletes a profile once the deletion is confirmed', async ({ page, user, signIn, api, apiAs }) => {
    const legalName = `Doomed ${unique()}`;
    await api.createTravellerProfile(user, { legalName });

    await signIn(page, user);
    await page.goto('/travellers');
    await (await openTraveller(page, legalName)).getByRole('button', { name: 'Delete', exact: true }).first().click();

    const confirmation = page.getByRole('dialog').filter({ hasText: 'Are you sure you want to delete' });
    await confirmation.getByRole('button', { name: 'Confirm' }).click();
    await expect(confirmation).toBeHidden();

    const remaining = await apiAs(user).listRecords('traveller_profiles', { filter: `legalName="${legalName}"` });
    expect(remaining.totalItems).toBe(0);
  });

  test('says which expenses keep a profile from being deleted', async ({ page, user, signIn, api, createTrip }) => {
    const legalName = `Owes money ${unique()}`;
    const profile = await api.createTravellerProfile(user, { legalName });
    const other = await api.createTravellerProfile(user, { legalName: `Pays ${unique()}` });
    const trip = await createTrip({ name: 'Porto', travellers: [profile.id as string, other.id as string] });
    const expense = await api.createRecord('trip_expenses', {
      trip: trip.id,
      name: 'Dinner',
      cost: { value: 50, currency: 'EUR' },
      splits: [
        { travellerId: profile.id, amount: 20 },
        { travellerId: other.id, amount: 30 },
      ],
    });
    // The owner of a profile does not see every trip it is on
    const stranger = await api.createUser(`${unique()}@example.com`);
    const secret = await api.createTrip(stranger, { name: 'Surprise party' });
    const hidden = await api.createRecord('trip_expenses', {
      trip: secret.id,
      name: 'Fireworks',
      cost: { value: 10, currency: 'EUR' },
      splits: [{ travellerId: profile.id, amount: 10 }],
    });
    const remaining = async () =>
      (await api.listRecords('traveller_profiles', { filter: `id="${profile.id}"` })).totalItems;

    await signIn(page, user);
    await page.goto('/travellers');
    const askToDelete = async () => {
      await (await openTraveller(page, legalName)).getByRole('button', { name: 'Delete', exact: true }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    };
    await askToDelete();

    const refusal = page.getByRole('dialog', { name: `${legalName} was not deleted` });
    await expect(refusal).toContainText('Dinner (Porto)');
    await expect(refusal).toContainText('1 expense on a trip you cannot see');
    await expect(refusal).not.toContainText(/Surprise party|Fireworks/);
    expect(await remaining()).toBe(1);
    await refusal.getByRole('button', { name: 'Close' }).last().click();
    await expect(refusal).toBeHidden();

    // A share of nothing does not stand in the way, and goes with the profile
    await api.updateRecord('trip_expenses', hidden.id as string, { splits: [] });
    await api.updateRecord('trip_expenses', expense.id as string, {
      splits: [
        { travellerId: profile.id, amount: 0 },
        { travellerId: other.id, amount: 50 },
      ],
    });
    await askToDelete();
    await expect(page.getByText('Traveler profile deleted successfully')).toBeVisible();
    expect(await remaining()).toBe(0);
    const saved = await api.listRecords('trip_expenses', { filter: `id="${expense.id}"` });
    expect(saved.items[0].splits).toEqual([{ travellerId: other.id, amount: 50 }]);
  });

  test('adds a passport from the traveler’s row', async ({ page, user, signIn, api, apiAs }) => {
    const legalName = `Passport holder ${unique()}`;
    const profile = await api.createTravellerProfile(user, { legalName });

    await signIn(page, user);
    await page.goto('/travellers');
    const row = await openTraveller(page, legalName);
    await expect(row.getByText('No passport saved yet.')).toBeVisible();

    await row.getByRole('button', { name: 'Add passport' }).click();
    const dialog = page.getByRole('dialog', { name: `Add a passport for ${legalName}` });
    await dialog.getByLabel('Passport number').fill('PT9081726');
    await dialog.getByLabel('Issuing country').fill('Portugal');
    await page.getByRole('option', { name: /Portugal/ }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    // the number is hidden but for its end until it is shown
    const passport = row.getByRole('listitem').filter({ hasText: 'Portugal' });
    await expect(passport).toContainText('1726');
    await expect(passport).not.toContainText('PT9081726');
    await passport.getByRole('button', { name: 'Show number' }).click();
    await expect(passport).toContainText('PT9081726');

    const saved = await apiAs(user).listRecords('traveller_profiles', { filter: `id="${profile.id}"` });
    expect(saved.items[0].passports).toEqual([
      expect.objectContaining({ number: 'PT9081726', issuingCountry: 'PT', nationality: 'PT' }),
    ]);
  });

  test('warns about a passport that runs out soon', async ({ page, user, signIn, api }) => {
    const legalName = `Nearly expired ${unique()}`;
    const soon = new Date();
    soon.setMonth(soon.getMonth() + 3);
    const later = new Date();
    later.setFullYear(later.getFullYear() + 8);
    const day = (date: Date) => date.toISOString().slice(0, 10);
    await api.createTravellerProfile(user, {
      legalName,
      passports: [
        { id: 'pp-soon', number: 'SOON1234', issuingCountry: 'FR', expiryDate: day(soon) },
        { id: 'pp-later', number: 'LATE5678', issuingCountry: 'CA', expiryDate: day(later) },
      ],
    });

    await signIn(page, user);
    await page.goto('/travellers');
    const row = await openTraveller(page, legalName);
    await expect(row.getByRole('listitem').filter({ hasText: 'France' })).toContainText('Expires');
    await expect(row.getByRole('listitem').filter({ hasText: 'Canada' })).toContainText('Valid until');
  });

  test('finds a traveler by name, email or ID number, and links to each', async ({ page, user, signIn, api }) => {
    const tag = unique();
    const ada = await api.createTravellerProfile(user, {
      legalName: `Ada ${tag}`,
      additionalFields: [{ key: 'known_traveller_number', label: 'Known Traveler Number (KTN)', value: `KTN${tag}` }],
    });
    await api.createTravellerProfile(user, {
      legalName: `Grace ${tag}`,
      passports: [{ id: 'pp1', number: `GB${tag}`, issuingCountry: 'GB' }],
    });

    await signIn(page, user);
    await page.goto('/travellers');
    const list = page.getByRole('navigation', { name: 'Travelers' });
    const search = page.getByRole('searchbox', { name: 'Search travelers' });

    await search.fill(`gb${tag}`);
    await expect(list.getByRole('link')).toHaveCount(1);
    await expect(list.getByRole('link', { name: new RegExp(`Grace ${tag}`) })).toBeVisible();

    await search.fill('united kingdom');
    await expect(list.getByRole('link', { name: new RegExp(`Grace ${tag}`) })).toBeVisible();

    // Enter opens the first traveler found
    await search.fill(`ktn${tag}`);
    await search.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#${ada.id}$`));
    await expect(page.getByRole('heading', { name: `Ada ${tag}` })).toBeVisible();

    await search.fill('nobody by this name');
    await expect(list.getByRole('status')).toHaveText(/No traveler matches/);

    // a traveler's link opens them directly
    await page.goto(`/travellers#${ada.id}`);
    await expect(page.getByRole('article', { name: `Ada ${tag}` })).toBeVisible();
  });

  test('copies another ID number with one click', async ({ page, context, browserName, user, signIn, api }) => {
    // Chromium blocks the clipboard unless allowed; Firefox allows writing on a click
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const legalName = `Copier ${unique()}`;
    await api.createTravellerProfile(user, {
      legalName,
      additionalFields: [{ key: 'global_entry', label: 'Global Entry ID', value: 'GE-123456' }],
    });

    await signIn(page, user);
    await page.goto('/travellers');
    const traveller = await openTraveller(page, legalName);
    await expect(traveller.getByRole('definition').filter({ hasText: 'GE-123456' })).toBeVisible();
    await traveller.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(page.getByRole('tooltip', { name: 'Copied' })).toBeVisible();
    if (browserName === 'chromium') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('GE-123456');
    }
  });

  test('assigns a profile to a trip', async ({ page, user, createTrip, signIn, api }) => {
    const profile = await api.createTravellerProfile(user, { legalName: 'Alan Turing' });
    const trip = await createTrip({ travellers: [profile.id as string] });

    await signIn(page, user);
    // Basic Information opens with the page
    await page.goto(`/trips/${trip.id}`);

    await expect(page.getByRole('region', { name: /Basic Information/ }).getByText('Alan Turing')).toBeVisible();
  });
});
