import { lowContrast, namelessControls } from '@tests/e2e/fixtures/a11y';
import { isoDay, unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

/** A day as notes store it: the date at midnight, written as UTC. */
const storedDay = (offset: number) => {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} 00:00:00.000Z`;
};

const box = (page: Page) => page.getByRole('textbox', { name: /^Your note about/ });
const addToday = (page: Page) => page.getByRole('button', { name: 'Add a note about today' });
const addButtons = (page: Page) => page.getByRole('button', { name: /^Add a note about/ });

test.describe('Trip journal', () => {
  test('writes, changes and deletes a note about a day', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ startDate: isoDay(-2), endDate: isoDay(2) });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);

    // Two days ago, yesterday and today; not the days still to come
    await expect(addButtons(page)).toHaveCount(3);
    await addToday(page).click();
    await expect(box(page)).toBeFocused();
    await expect(page.getByText('Everyone on the trip can read this.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
    // j and k jump between days, but not while writing
    await box(page).pressSequentially('Best ramen, jk');
    await box(page).press('Enter');
    await box(page).pressSequentially('Mia lost a tooth');
    await page.getByRole('button', { name: 'Save' }).click();

    const note = page.getByRole('article', { name: /^Your note about/ });
    await expect(note).toContainText('Best ramen, jk\nMia lost a tooth', { useInnerText: true });
    await expect(box(page)).toHaveCount(0);
    // One note each
    await expect(addButtons(page)).toHaveCount(2);
    const { items } = await api.listRecords('trip_journal', { filter: `trip="${trip.id}"` });
    expect(items).toMatchObject([{ day: storedDay(0), author: user.id, authorName: user.name }]);

    await note.getByRole('button', { name: 'Edit note' }).click();
    await box(page).fill('Best ramen of the trip');
    await box(page).press('Control+Enter');
    await expect(note).toContainText('Best ramen of the trip');
    await page.reload();
    await expect(note).toContainText('Best ramen of the trip');

    await note.getByRole('button', { name: 'Delete note' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(note).toHaveCount(0);
    await expect(addToday(page)).toBeVisible();
    expect((await api.listRecords('trip_journal', { filter: `trip="${trip.id}"` })).totalItems).toBe(0);
  });

  test('keeps what was typed when another tab of the trip is opened', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ startDate: isoDay(-1), endDate: isoDay(1) });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await addToday(page).click();
    await box(page).fill('Half a thought');
    await page.getByRole('tab', { name: 'Expenses' }).click();
    await page.getByRole('tab', { name: 'Itinerary' }).click();
    await addToday(page).click();
    await expect(box(page)).toHaveValue('Half a thought');

    // Until it is thrown away
    await page.getByRole('button', { name: 'Cancel' }).click();
    await addToday(page).click();
    await expect(box(page)).toHaveValue('');
  });

  test('someone who only travels on the trip writes too, and changes nobody else’s', async ({
    page,
    user,
    createUser,
    createTrip,
    signIn,
    api,
  }) => {
    const email = `tia-${unique()}@example.com`;
    const profile = await api.createTravellerProfile(user, { email, legalName: 'Tia' });
    const tia = await api.createUser(email, 'e2e-password-1234', 'Tia');
    const ben = await createUser('Ben');
    const trip = await createTrip({ startDate: isoDay(-1), endDate: isoDay(1) });
    await api.updateRecord('trips', trip.id, { travellers: [profile.id], collaborators: [ben.id] });
    const write = (author: string, text: string) =>
      api.createRecord('trip_journal', { trip: trip.id, author, day: storedDay(0), text });
    await write(user.id, 'Written by the owner');

    await signIn(page, tia);
    await page.goto(`/trips/${trip.id}#itinerary`);
    const owners = page.getByRole('article', { name: /^Note by Test User about/ });
    await expect(owners).toContainText('Written by the owner');
    await expect(owners.getByRole('button')).toHaveCount(0);
    await addToday(page).click();
    await box(page).fill('Written by Tia');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('article', { name: /^Your note about/ })).toContainText('Written by Tia');
    await expect(page.getByRole('article')).toHaveCount(2);

    // A collaborator can delete any note, like everything on the trip, but not change its words
    const bensPage = await (await page.context().browser()!.newContext()).newPage();
    await signIn(bensPage, ben);
    await bensPage.goto(`/trips/${trip.id}#itinerary`);
    const tias = bensPage.getByRole('article', { name: /^Note by Tia about/ });
    await expect(tias.getByRole('button', { name: 'Delete note' })).toBeVisible();
    await expect(tias.getByRole('button', { name: 'Edit note' })).toHaveCount(0);
    await bensPage.context().close();
  });

  test('is written offline by someone who only travels on the trip', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const email = `tia-${unique()}@example.com`;
    const profile = await api.createTravellerProfile(user, { email, legalName: 'Tia' });
    const tia = await api.createUser(email, 'e2e-password-1234', 'Tia');
    const trip = await createTrip({ startDate: isoDay(-1), endDate: isoDay(1) });
    await api.updateRecord('trips', trip.id, { travellers: [profile.id] });
    await signIn(page, tia);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await expect(addToday(page)).toBeVisible();
    await expect(page.getByText(/Available offline/)).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
    await addToday(page).click();
    await box(page).fill('No signal on the ferry');
    await page.getByRole('button', { name: 'Save' }).click();
    const note = page.getByRole('article', { name: /^Your note about/ });
    await expect(note).toContainText('No signal on the ferry');
    await expect(note.getByText('Not synced')).toBeVisible();

    // Meanwhile, someone with a connection writes about the same day
    await api.createRecord('trip_journal', { trip: trip.id, author: user.id, day: storedDay(0), text: 'Seasick' });

    await context.setOffline(false);
    await expect(page.getByText('Not synced')).toHaveCount(0);
    await expect(note).toContainText('No signal on the ferry');
    await expect(page.getByRole('article', { name: /^Note by Test User about/ })).toContainText('Seasick');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Changes to review' })).toHaveCount(0);
    const { items } = await api.listRecords('trip_journal', { filter: `trip="${trip.id}" && author="${tia.id}"` });
    expect(items).toMatchObject([{ text: 'No signal on the ferry', authorName: 'Tia' }]);
  });

  test('shows a note from outside the dates of the trip, and one without an account', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(-3), endDate: isoDay(-2) });
    await api.createRecord('trip_journal', { trip: trip.id, authorName: 'Ida', day: storedDay(-9), text: 'Packed' });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    const note = page.getByRole('article', { name: /^Note by Ida about/ });
    await note.getByRole('button', { name: 'Edit note' }).click();
    await page.getByRole('textbox', { name: /^Note by Ida/ }).fill('Packed too much');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(note).toContainText('Packed too much');

    // Saving one box leaves the other open
    await page
      .getByRole('button', { name: /^Add a note about/ })
      .first()
      .click();
    await box(page).fill('My own words');
    await note.getByRole('button', { name: 'Edit note' }).click();
    await page.getByRole('textbox', { name: /^Note by Ida/ }).fill('Packed far too much');
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(note).toContainText('Packed far too much');
    await expect(box(page)).toHaveValue('My own words');
  });

  test('a trip under way opens at today, also when its notes come late', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(-6), endDate: isoDay(6) });
    for (const day of [-6, -5, -4, -3, -2, -1]) {
      const text = 'A long day.\n'.repeat(12);
      await api.createRecord('trip_journal', { trip: trip.id, author: user.id, day: storedDay(day), text });
    }
    let letNotesIn = () => {};
    const held = new Promise<void>((resolve) => (letNotesIn = resolve));
    await page.route('**/api/collections/trip_journal/records*', async (route) => {
      await held;
      await route.continue();
    });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    const today = page.getByRole('region').filter({ has: page.getByText('Today', { exact: true }) });
    await expect(today).toBeInViewport();
    letNotesIn();
    await expect(page.getByRole('article')).toHaveCount(6);
    await expect(today).toBeInViewport();
  });

  test('the home page offers to write about a trip that just ended', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ name: 'Madeira', startDate: isoDay(-5), endDate: isoDay(-3) });
    // The photos stay out of it
    await page.route('**/site-settings.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), photosEnabled: false } });
    });
    await signIn(page, user);
    await page.goto('/');
    const card = page.getByRole('region', { name: 'Back from Madeira?' });
    await expect(card.getByRole('button', { name: 'Add your photos' })).toHaveCount(0);
    await card.getByRole('link', { name: 'Write notes' }).click();
    await expect(addButtons(page)).toHaveCount(3);

    await api.createRecord('trip_journal', { trip: trip.id, author: user.id, day: storedDay(-4), text: 'Levadas' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Past Trips' })).toBeVisible();
    await expect(page.getByText(/^Back from/)).toHaveCount(0);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`fits a phone and is readable in ${colorScheme}`, async ({ page, user, createTrip, signIn, api }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 390, height: 844 });
      const trip = await createTrip({ startDate: isoDay(-3), endDate: isoDay(1) });
      const text = `A long day. ${'W'.repeat(120)}`;
      await api.createRecord('trip_journal', { trip: trip.id, author: user.id, day: storedDay(-1), text });
      await signIn(page, user);
      await page.goto(`/trips/${trip.id}#itinerary`);
      await expect(page.getByRole('article')).toBeVisible();
      await addToday(page).click();
      await expect(box(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(
        0
      );
      expect(await lowContrast(page)).toEqual([]);
      expect(await namelessControls(page)).toEqual([]);
    });
  }
});
