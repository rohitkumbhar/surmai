import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone.js';
import utc from 'dayjs/plugin/utc.js';

import { unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { CreateNewTripPage } from '@tests/e2e/pages/CreateNewTrip/CreateNewTripPage';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

import type { Browser, BrowserContext, Page } from '@playwright/test';
import type { SeededUser } from '@tests/e2e/fixtures/api';

dayjs.extend(utc);
dayjs.extend(timezone);

/*
  The same trip, saved in one time zone and opened in others, must show the
  same days and the same booking times everywhere. Each browser here runs in
  its own zone, as a traveller's and a collaborator's would.
*/

const PARIS = { id: 'paris', name: 'Paris', countryName: 'France', timezone: 'Europe/Paris' };

// Days in the current month, so the date pickers open on them
const firstDay = dayjs().startOf('month').add(9, 'day');
const lastDay = firstDay.add(4, 'day');
const range = `${firstDay.format('MMM D, YYYY')} - ${lastDay.format('MMM D, YYYY')}`;

type OpenIn = (zone: string) => Promise<Page>;

const opener = (browser: Browser, baseURL: string | undefined, contexts: BrowserContext[]) => {
  return async (zone: string, user: SeededUser, signIn: (page: Page, user: SeededUser) => Promise<void>) => {
    const context = await browser.newContext({
      baseURL,
      timezoneId: zone,
      viewport: { width: 1920, height: 1080 },
      locale: 'en-US',
    });
    contexts.push(context);
    const page = await context.newPage();
    await signIn(page, user);
    return page;
  };
};

const header = (page: Page) => page.locator('#app-header');

test.describe('Time zones', () => {
  let contexts: BrowserContext[] = [];
  let openIn: OpenIn;

  test.beforeEach(async ({ browser, baseURL, user, signIn }) => {
    contexts = [];
    const open = opener(browser, baseURL, contexts);
    openIn = (zone) => open(zone, user, signIn);
  });

  test.afterEach(async () => {
    await Promise.all(contexts.map((context) => context.close()));
  });

  test('a trip created in Paris shows the same days around the world', async ({ api }) => {
    const paris = await openIn('Europe/Paris');
    const create = new CreateNewTripPage(paris);
    await create.goto();
    const name = `Paris ${unique()}`;
    await create.fillTripForm({
      name,
      description: 'Created in Paris',
      startDate: firstDay.format('YYYY-MM-DD'),
      endDate: lastDay.format('YYYY-MM-DD'),
      destinations: ['New York'],
    });
    const tripId = await create.clickCreateTripButton();
    await expect(header(paris).getByText(range)).toBeVisible();

    // Stored as days, next to the dates an older app reads
    const trip = (await api.listRecords('trips', { filter: `id="${tripId}"` })).items[0];
    expect(trip.startDay).toBe(`${firstDay.format('YYYY-MM-DD')} 00:00:00.000Z`);
    expect(trip.endDay).toBe(`${lastDay.format('YYYY-MM-DD')} 00:00:00.000Z`);
    expect(trip.daysSource).toBe('picked');
    expect(trip.startDate).toBe(
      dayjs.tz(firstDay.format('YYYY-MM-DD'), 'Europe/Paris').utc().format('YYYY-MM-DD HH:mm:ss.SSS[Z]')
    );

    for (const zone of ['America/New_York', 'Asia/Tokyo', 'Pacific/Honolulu', 'Pacific/Kiritimati']) {
      const page = await openIn(zone);
      await new ViewTripPage(page).goto(tripId);
      await expect(header(page).getByText(name)).toBeVisible();
      await expect(header(page).getByText(range), `in ${zone}`).toBeVisible();
    }
  });

  test('a trip an older app saved in New York shows its days everywhere', async ({ createTrip }) => {
    // What the create form used to send from New York: local midnight, and
    // the end of the last day to the second.
    const day = (d: dayjs.Dayjs, time: string) =>
      dayjs
        .tz(`${d.format('YYYY-MM-DD')} ${time}`, 'America/New_York')
        .utc()
        .format('YYYY-MM-DD HH:mm:ss.SSS[Z]');
    const trip = await createTrip({ startDate: day(firstDay, '00:00:00'), endDate: day(lastDay, '23:59:59') });

    for (const zone of ['America/New_York', 'Europe/Paris', 'Asia/Tokyo', 'Pacific/Honolulu']) {
      const page = await openIn(zone);
      await new ViewTripPage(page).goto(trip.id);
      await expect(header(page).getByText(range), `in ${zone}`).toBeVisible();
    }
  });

  test('trip dates changed in Tokyo read the same in Los Angeles', async ({ createTrip, api }) => {
    const trip = await createTrip({ startDate: firstDay.format('YYYY-MM-DD'), endDate: lastDay.format('YYYY-MM-DD') });
    const newFirst = firstDay.add(2, 'day');
    const newLast = lastDay.add(3, 'day');

    const tokyo = await openIn('Asia/Tokyo');
    const view = new ViewTripPage(tokyo);
    await view.goto(trip.id);
    await view.openAccordionSection('Basic Information');
    await tokyo.getByRole('button', { name: 'Actions' }).click();
    await tokyo.getByRole('menuitem', { name: 'Edit' }).click();
    const dialog = tokyo.getByRole('dialog', { name: 'Edit Trip' });
    await dialog.locator('[data-testid="trip-dates"]').click();
    await tokyo.click(`button[aria-label="${newFirst.format('D MMMM YYYY')}"]`);
    await tokyo.click(`button[aria-label="${newLast.format('D MMMM YYYY')}"]`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    const moved = `${newFirst.format('MMM D, YYYY')} - ${newLast.format('MMM D, YYYY')}`;
    await expect(header(tokyo).getByText(moved)).toBeVisible();

    const stored = (await api.listRecords('trips', { filter: `id="${trip.id}"` })).items[0];
    expect(stored.startDay).toBe(`${newFirst.format('YYYY-MM-DD')} 00:00:00.000Z`);
    expect(stored.endDay).toBe(`${newLast.format('YYYY-MM-DD')} 00:00:00.000Z`);

    const losAngeles = await openIn('America/Los_Angeles');
    await new ViewTripPage(losAngeles).goto(trip.id);
    await expect(header(losAngeles).getByText(moved)).toBeVisible();
  });

  test('a booking time entered in Tokyo reads the same in Los Angeles', async ({ createTrip, api }) => {
    const trip = await createTrip({
      startDate: firstDay.format('YYYY-MM-DD'),
      endDate: lastDay.format('YYYY-MM-DD'),
      destinations: [PARIS],
    });
    const activityName = `Louvre ${unique()}`;

    const tokyo = await openIn('Asia/Tokyo');
    const tokyoTrip = new ViewTripPage(tokyo);
    await tokyoTrip.goto(trip.id);
    await tokyoTrip.addActivity({
      name: activityName,
      startDate: firstDay.add(1, 'day').format('YYYY-MM-DD'),
      endDate: firstDay.add(1, 'day').format('YYYY-MM-DD'),
      address: 'Rue de Rivoli',
      destinationName: 'Paris',
    });
    await expect(tokyo.getByRole('button', { name: 'Save', exact: true })).toBeHidden();

    // Stored as the time on the clock in Tokyo's form, with the zone of the
    // place picked, Paris, where it happens
    const activity = (await api.listRecords('activities', { filter: `trip="${trip.id}"` })).items[0];
    const wall = dayjs.utc(String(activity.startDate));
    expect(wall.format('YYYY-MM-DD')).toBe(firstDay.add(1, 'day').format('YYYY-MM-DD'));
    expect(activity.timezone).toBe('Europe/Paris');
    expect(activity.timezoneSource).toEqual({ timezone: 'place' });

    const shown = async (page: Page) => {
      const view = new ViewTripPage(page);
      await view.goto(trip.id);
      await view.openAccordionSection('Activities');
      const panel = page.getByRole('region', { name: /Activities/i });
      await expect(panel.getByText(activityName)).toBeVisible();
      return panel.innerText();
    };
    const inTokyo = await shown(tokyo);
    expect(inTokyo).toContain(wall.format('MMM D, YYYY'));

    for (const zone of ['America/Los_Angeles', 'Europe/Paris', 'Pacific/Kiritimati']) {
      const page = await openIn(zone);
      expect(await shown(page), `in ${zone}`).toBe(inTokyo);
    }
  });
});
