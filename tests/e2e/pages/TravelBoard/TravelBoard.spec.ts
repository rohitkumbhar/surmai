import dayjs from 'dayjs';

import { expect, test } from '@tests/e2e/fixtures/test';

/** A local time on a given day of this year, stored the way the app stores one. */
const thisYearAt = (month: number, day: number, hour = 9): string => {
  const date = new Date();
  date.setMonth(month - 1, day);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString().replace('T', ' ');
};

const currentYear = dayjs().year();

test.describe('Travel Board', () => {
  test('counts nothing for a year with no trips', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/travel-board');

    await expect(page.locator('#app-header').getByText('Travel Board')).toBeVisible();
    await expect(page.getByText(`No trips in ${currentYear}.`)).toBeVisible();
  });

  test('counts the trips, days and countries of the selected year', async ({ page, user, createTrip, signIn }) => {
    // Two trips inside this year: 5 days and 3 days.
    await createTrip({
      name: 'Spring break',
      startDate: thisYearAt(3, 1, 0),
      endDate: thisYearAt(3, 5, 0),
      destinations: [{ id: 'pl-1', name: 'Paris', countryName: 'France' }],
    });
    await createTrip({
      name: 'Autumn city break',
      startDate: thisYearAt(10, 10, 0),
      endDate: thisYearAt(10, 12, 0),
      destinations: [{ id: 'pl-2', name: 'Tokyo', countryName: 'Japan' }],
    });

    await signIn(page, user);
    await page.goto(`/travel-board?year=${currentYear}`);

    const numbers = page.getByRole('region', { name: 'The numbers' });
    await expect(numbers.getByText('Trips', { exact: true }).locator('..')).toContainText('2');
    // 5 days and 3 days
    await expect(numbers.getByText('Days away', { exact: true }).locator('..')).toContainText('8');
    await expect(numbers.getByText('Countries', { exact: true }).locator('..')).toContainText('2');

    // France first: more days there
    const countries = page.getByRole('list', { name: 'Countries' }).getByRole('listitem');
    await expect(countries.first()).toContainText('France');
    await expect(countries.first()).toContainText('5 days');
    await expect(countries.nth(1)).toContainText('Japan');
    await expect(countries.nth(1)).toContainText('3 days');

    const trips = page.getByRole('region', { name: `Trips in ${currentYear}` });
    await expect(trips.getByRole('link', { name: 'Autumn city break' })).toBeVisible();
    await expect(trips.getByRole('link', { name: 'Spring break' })).toBeVisible();
  });

  test('counts the stays and the nights', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({
      name: 'With a stay',
      startDate: thisYearAt(6, 1, 0),
      endDate: thisYearAt(6, 10, 0),
    });
    await api.createRecord('lodgings', {
      trip: trip.id,
      type: 'hotel',
      name: 'Hotel Bristol',
      address: '1 Rue de la Paix',
      startDate: thisYearAt(6, 2, 15),
      endDate: thisYearAt(6, 5, 11),
      metadata: { place: { id: 'pl-paris', name: 'Paris' } },
    });

    await signIn(page, user);
    await page.goto(`/travel-board?year=${currentYear}`);

    // Three nights: the 2nd, the 3rd and the 4th.
    const stays = page.getByRole('region', { name: 'Where you stayed' });
    await expect(stays.getByRole('listitem').filter({ hasText: 'Hotel' })).toContainText('3 nights');
    await expect(stays.getByRole('listitem').filter({ hasText: 'Hotel' })).toContainText('1 stay');
  });

  test('leaves out a trip from another year', async ({ page, user, createTrip, signIn }) => {
    await createTrip({
      name: 'This year',
      startDate: thisYearAt(5, 1, 0),
      endDate: thisYearAt(5, 3, 0),
    });

    await signIn(page, user);
    await page.goto(`/travel-board?year=${currentYear - 1}`);

    await expect(page.getByText(`No trips in ${currentYear - 1}.`)).toBeVisible();
  });

  test('counts every year under All time', async ({ page, user, createTrip, signIn }) => {
    await createTrip({ name: 'This year', startDate: thisYearAt(5, 1, 0), endDate: thisYearAt(5, 3, 0) });
    const lastYear = (month: number, day: number) =>
      thisYearAt(month, day, 0).replace(/^\d{4}/, String(currentYear - 1));
    await createTrip({ name: 'Last year', startDate: lastYear(5, 1), endDate: lastYear(5, 2) });

    await signIn(page, user);
    await page.goto(`/travel-board?year=${currentYear}`);
    await page.getByText('All time', { exact: true }).click();

    await expect(page).toHaveURL(/year=all/);
    await expect(page.getByRole('heading', { name: 'All your travel' })).toBeVisible();
    const numbers = page.getByRole('region', { name: 'The numbers' });
    await expect(numbers.getByText('Trips', { exact: true }).locator('..')).toContainText('2');
    await expect(numbers).toContainText('over 2 years');
    await expect(page.getByRole('region', { name: 'Every trip' }).getByRole('link')).toHaveCount(2);
  });

  test('keeps a dozen years of trips on a phone screen, with the chosen year in sight', async ({
    page,
    user,
    createTrip,
    signIn,
  }) => {
    const first = currentYear - 11;
    for (let year = first; year <= currentYear; year++) {
      const at = (day: number) => thisYearAt(5, day, 0).replace(/^\d{4}/, String(year));
      await createTrip({ name: `Trip of ${year}`, startDate: at(1), endDate: at(3) });
    }

    await page.setViewportSize({ width: 390, height: 800 });
    await signIn(page, user);
    await page.goto(`/travel-board?year=${first}`);

    const picker = page.getByRole('radiogroup', { name: 'Year' });
    await expect(picker.getByRole('radio')).toHaveCount(13);
    // the list scrolls sideways rather than making the page wider than the phone
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(picker.getByText(String(first), { exact: true })).toBeInViewport();

    // nothing came before the first year, so there is nothing to compare it with
    const trips = page.getByRole('region', { name: 'The numbers' }).getByText('Trips', { exact: true }).locator('..');
    await expect(trips).toContainText('1');
    await expect(trips).not.toContainText('vs');
  });
});
