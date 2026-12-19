import { isoDay, unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

test.describe('My Trips', () => {
  test('lists a trip and opens it', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: `Lisbon ${unique()}` });
    await signIn(page, user);

    await page.goto('/');

    // A trip under way also shows in "Happening now", so open it from the list
    const card = page.getByRole('region', { name: 'Upcoming Trips' }).getByRole('link', { name: trip.name });
    await expect(card).toBeVisible();

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/trips/${trip.id}`));
    await expect(page.locator('#app-header').getByText(trip.name)).toBeVisible();
  });

  test('separates upcoming trips from trips in the past', async ({ page, user, createTrip, signIn }) => {
    const upcoming = await createTrip({
      name: `Upcoming ${unique()}`,
      startDate: isoDay(20),
      endDate: isoDay(27),
    });
    const past = await createTrip({
      name: `Past ${unique()}`,
      startDate: isoDay(-40),
      endDate: isoDay(-33),
    });

    await signIn(page, user);
    await page.goto('/');

    const upcomingTrips = page.getByRole('region', { name: 'Upcoming Trips' });
    const pastTrips = page.getByRole('region', { name: 'Past Trips' });
    await expect(upcomingTrips.getByText(upcoming.name)).toBeVisible();
    await expect(pastTrips.getByText(past.name)).toBeVisible();

    await expect(upcomingTrips.getByText(past.name)).toBeHidden();
    await expect(pastTrips.getByText(upcoming.name)).toBeHidden();
  });

  test('does not list a trip belonging to somebody else', async ({
    page,
    user,
    createUser,
    createTrip,
    signIn,
  }) => {
    const stranger = await createUser('stranger');
    const theirs = await createTrip({ name: `Private ${unique()}` }, stranger);
    const mine = await createTrip({ name: `Mine ${unique()}` });

    await signIn(page, user);
    await page.goto('/');

    await expect(page.getByRole('link', { name: mine.name, exact: true })).toBeVisible();
    await expect(page.getByText(theirs.name)).toBeHidden();
  });

  test('offers to start a trip when there are none', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/');

    await expect(page.getByRole('region', { name: 'Upcoming Trips' }).getByText('No upcoming trips.')).toBeVisible();
    await expect(page.getByText('No trips in the past year.')).toBeVisible();

    await page.getByRole('button', { name: 'New Trip' }).first().click();
    await expect(page).toHaveURL(/\/trips\/create/);
  });
});
