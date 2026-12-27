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

  test('lines up the columns of past trips and uses the whole width', async ({ page, user, createTrip, signIn }) => {
    await createTrip({ name: 'Short', startDate: isoDay(-3), endDate: isoDay(-2) });
    await createTrip({ name: 'A trip with quite a long name', startDate: isoDay(-200), endDate: isoDay(-133) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, user);
    await page.goto('/');

    const pastTrips = page.getByRole('region', { name: 'Past Trips' });
    await expect(pastTrips.getByRole('listitem')).toHaveCount(2);

    const { lefts, gapAtEnd } = await pastTrips.evaluate((panel) => {
      const rows = [...panel.querySelectorAll('li')];
      return {
        lefts: rows.map((row) => [...row.children].map((cell) => Math.round(cell.getBoundingClientRect().left))),
        gapAtEnd:
          panel.getBoundingClientRect().right -
          Math.max(...rows.map((row) => row.lastElementChild!.getBoundingClientRect().right)),
      };
    });
    expect(lefts[0]).toEqual(lefts[1]);
    // the picture, 28px wide, and a gap before the name
    expect(lefts[0][1] - lefts[0][0]).toBeGreaterThan(36);
    expect(gapAtEnd).toBeLessThan(40);
  });

  test('does not list a trip belonging to somebody else', async ({ page, user, createUser, createTrip, signIn }) => {
    const stranger = await createUser('stranger');
    const theirs = await createTrip({ name: `Private ${unique()}` }, stranger);
    const mine = await createTrip({ name: `Mine ${unique()}` });

    await signIn(page, user);
    await page.goto('/');

    await expect(page.getByRole('link', { name: mine.name, exact: true })).toBeVisible();
    await expect(page.getByText(theirs.name)).toBeHidden();
  });

  test('keeps the buttons where they are while the side column loads', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: `Still ${unique()}`, startDate: isoDay(30), endDate: isoDay(34) });
    await signIn(page, user);
    // The last thing the side column waits for
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/api/collections/traveller_profiles/records*', async (route) => {
      await held;
      await route.continue();
    });

    await page.goto('/');
    const hotel = page.getByRole('region', { name: trip.name }).getByRole('link', { name: 'Hotel', exact: true });
    await expect(page.getByText('0 of 6 ready')).toBeVisible();
    const before = await hotel.boundingBox();

    answer();
    await expect(page.getByRole('region', { name: 'Get set up' })).toBeVisible();
    expect((await hotel.boundingBox())!.x).toBe(before!.x);
  });

  test('opens a filled-in form from each button on the next trip', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: `Plan ${unique()}`, startDate: isoDay(30), endDate: isoDay(34) });
    await signIn(page, user);

    for (const [button, title] of [
      ['Flight', 'Add new flight'],
      ['Train', 'Add new train'],
      ['Car', 'Add new car'],
      ['Hotel', 'Add Lodging'],
      ['Activity', 'Add Activity'],
    ]) {
      await page.goto('/');
      await page.getByRole('region', { name: trip.name }).getByRole('link', { name: button, exact: true }).click();
      await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    }
  });

  test('sends you to your own travel info to add your traveler profile', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/');

    await page.getByRole('region', { name: 'Get set up' }).getByRole('link', { name: 'Add', exact: true }).click();
    await expect(page).toHaveURL(/\/profile#travel_info$/);
    await expect(page.getByRole('heading', { name: 'Travel Info', exact: true })).toBeVisible();
  });

  test('offers to start a trip when there are none', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/');

    await expect(page.getByRole('region', { name: 'Upcoming Trips' }).getByText('No upcoming trips.')).toBeVisible();
    await expect(page.getByText('No trips in the past year.')).toBeVisible();

    await page.getByRole('button', { name: 'New Trip' }).click();
    await expect(page).toHaveURL(/\/trips\/create/);
  });
});
