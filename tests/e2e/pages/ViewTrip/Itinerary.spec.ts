import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat.js';

import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

/**
 * A local time on a day relative to today, stored the way the app stores one:
 * the instant that matches that wall clock time here.
 */
const atHour = (dayOffset: number, hour: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString().replace('T', ' ');
};

// The day headings are formatted with 'LL', which needs the plugin the app
// loads in main.tsx. Playwright's process does not run vitest.setup.ts.
dayjs.extend(localizedFormat);

const heading = (dayOffset: number) => dayjs().add(dayOffset, 'day').format('LL');

test.describe('Trip itinerary', () => {
  test('groups the entries under the day they fall on, in time order', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(5) });

    // Seeded out of order on purpose.
    await api.createRecord('activities', {
      trip: trip.id,
      name: 'Afternoon museum',
      address: 'Somewhere',
      startDate: atHour(1, 14),
      endDate: atHour(1, 16),
      metadata: { place: { id: 'pl-paris', name: 'Paris' } },
    });
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'train',
      origin: 'Morning train',
      destination: 'St Pancras',
      departureTime: atHour(1, 8),
      arrivalTime: atHour(1, 10),
      metadata: { provider: 'Eurostar' },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Itinerary');

    await expect(page.getByText(heading(1))).toBeVisible();

    // Trains, stays and activities load separately and the day is drawn again
    // as each arrives, so reading the panel once can catch it with only the
    // train in it. Wait for both, in order.
    const dayPanel = page.getByRole('region').filter({ hasText: 'Morning train' }).first();
    await expect(dayPanel).toHaveText(/Morning train[\s\S]*Afternoon museum/);
  });

  test('lists every day of the trip, with or without plans', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(8) });
    // Only an entry well into the trip, so most days have nothing on them.
    await api.createRecord('activities', {
      trip: trip.id,
      name: 'Late activity',
      address: 'Somewhere',
      startDate: atHour(6, 10),
      endDate: atHour(6, 12),
      metadata: { place: { id: 'pl-paris', name: 'Paris' } },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Itinerary');

    // The whole trip shows at once: no paging through it a day at a time.
    await expect(page.getByText('Late activity')).toBeVisible();
    for (const day of [1, 2, 6, 8]) {
      await expect(page.getByRole('heading', { name: heading(day) })).toBeAttached();
    }
    await expect(page.getByRole('region', { name: heading(2) }).getByText('Nothing planned')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show Next Day' })).toHaveCount(0);
  });

  test('jumps to a day from the list of days', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(20) });
    await api.createRecord('activities', {
      trip: trip.id,
      name: 'Far day activity',
      address: 'Somewhere',
      startDate: atHour(18, 10),
      endDate: atHour(18, 12),
      metadata: { place: { id: 'pl-paris', name: 'Paris' } },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Itinerary');

    const days = page.getByRole('navigation', { name: 'Days' });
    await days.getByRole('button', { name: dayjs().add(18, 'day').format('MMM D'), exact: false }).click();

    await expect(page.getByRole('heading', { name: heading(18) })).toBeInViewport();
    await expect(page.getByRole('heading', { name: heading(18) })).toBeFocused();
    await expect(page.getByText('Far day activity')).toBeInViewport();
  });

  test('a day in the middle of a journey says so', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(3) });
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'train',
      origin: 'Seattle',
      destination: 'Chicago',
      // The time on the clock there, as Surmai keeps it
      departureTime: `${isoDay(1).slice(0, 10)} 16:00:00.000Z`,
      arrivalTime: `${isoDay(3).slice(0, 10)} 08:00:00.000Z`,
      metadata: { provider: 'Amtrak' },
    });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Itinerary');

    const days = page.locator('section').filter({ has: page.getByText(/^Day \d$/) });
    await expect(days).toHaveCount(3);
    for (const [index, time] of ['4:00 PM', 'All day', '8:00 AM'].entries()) {
      await expect(days.nth(index)).toContainText(new RegExp(`${time}\\s*Seattle to Chicago`));
    }
  });

  test('shows a stay on both the day it starts and the day it ends', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(8) });
    await api.createRecord('lodgings', {
      trip: trip.id,
      type: 'hotel',
      name: 'Hotel Bristol',
      address: '1 Rue de la Paix',
      startDate: atHour(1, 15),
      endDate: atHour(2, 11),
      metadata: { place: { id: 'pl-paris', name: 'Paris' } },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Itinerary');

    // Check-in on the first day and check-out on the second, both in the
    // window the itinerary opens on.
    await expect(page.getByText(heading(1))).toBeVisible();
    await expect(page.getByText(heading(2))).toBeVisible();
    await expect(page.getByText('Hotel Bristol')).toHaveCount(2);
  });
});
