import { unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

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

    await expect(page.getByText(name)).toBeVisible();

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
    await expect(page.getByText('Grace Hopper')).toBeVisible();

    // Each traveler's row has its own Edit
    await page
      .getByRole('article', { name: 'Grace Hopper' })
      .getByRole('button', { name: 'Edit', exact: true })
      .first()
      .click();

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

    await expect(page.getByText('Rear Admiral Hopper')).toBeVisible();
  });

  test('lets a manager rename a profile but not change its email', async ({ page, user, signIn, api }) => {
    const owner = await api.createUser(`${unique()}@example.com`);
    const legalName = `Managed ${unique()}`;
    await api.createTravellerProfile(owner, { legalName, managers: [user.record.id] });

    await signIn(page, user);
    await page.goto('/travellers');
    await page
      .getByRole('article', { name: legalName })
      .getByRole('button', { name: 'Edit', exact: true })
      .first()
      .click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Email')).not.toBeEditable();
    await dialog.getByLabel('Official Name').fill(`${legalName} renamed`);
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText(`${legalName} renamed`)).toBeVisible();
  });

  test('deletes a profile once the deletion is confirmed', async ({ page, user, signIn, api, apiAs }) => {
    const legalName = `Doomed ${unique()}`;
    await api.createTravellerProfile(user, { legalName });

    await signIn(page, user);
    await page.goto('/travellers');
    await expect(page.getByText(legalName)).toBeVisible();

    await page
      .getByRole('article', { name: legalName })
      .getByRole('button', { name: 'Delete', exact: true })
      .first()
      .click();

    const confirmation = page.getByRole('dialog').filter({ hasText: 'Are you sure you want to delete' });
    await confirmation.getByRole('button', { name: 'Confirm' }).click();
    await expect(confirmation).toBeHidden();

    const remaining = await apiAs(user).listRecords('traveller_profiles', { filter: `legalName="${legalName}"` });
    expect(remaining.totalItems).toBe(0);
  });

  test('adds a passport from the traveler’s row', async ({ page, user, signIn, api, apiAs }) => {
    const legalName = `Passport holder ${unique()}`;
    const profile = await api.createTravellerProfile(user, { legalName });

    await signIn(page, user);
    await page.goto('/travellers');
    const row = page.getByRole('article', { name: legalName });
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
    const row = page.getByRole('article', { name: legalName });
    await expect(row.getByRole('listitem').filter({ hasText: 'France' })).toContainText('Expires');
    await expect(row.getByRole('listitem').filter({ hasText: 'Canada' })).toContainText('Valid until');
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
