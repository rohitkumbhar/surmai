import { randomUUID } from 'node:crypto';

import { lowContrast, namelessControls } from '@tests/e2e/fixtures/a11y';
import { isoDay, unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

const mockServices = process.env.MOCK_SERVICES_URL || 'http://127.0.0.1:8099';

type Album = { id: string; name: string; photos: object[]; password?: boolean; down?: boolean };

/** Photos taken on a day, a minute apart from nine in the morning. */
const photosOf = (day: number, count: number, type = 'IMAGE') =>
  Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    type,
    localDateTime: `${isoDay(day).slice(0, 10)}T09:${String(i).padStart(2, '0')}:00.000Z`,
    width: 4000,
    height: 3000,
  }));

/** Puts an album on the mock Immich server. */
const immichAlbum = async (page: Page, name: string, photos: object[]) => {
  const slug = `album-${unique()}`;
  const album: Album = { id: randomUUID(), name, photos };
  const change = async (values: Partial<Album>) => {
    Object.assign(album, values);
    await page.request.put(`${mockServices}/immich/${slug}`, { data: album });
  };
  await change({});
  return { link: `${mockServices}/s/${slug}`, change };
};

const openAlbums = async (page: Page) => {
  await page.getByRole('button', { name: 'More trip actions' }).click();
  await page.getByRole('menuitem', { name: 'Photo album' }).click();
  return page.getByRole('dialog', { name: 'Photo album' });
};

const addAlbum = async (page: Page, link: string) => {
  const dialog = await openAlbums(page);
  await dialog.getByLabel('Shared link of an Immich album').fill(link);
  await dialog.getByRole('button', { name: 'Look up album' }).click();
  await dialog.getByRole('button', { name: 'Add to trip' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  return dialog;
};

/** Whether the copy of a trip saved on this device knows of an album. */
const savedWithAlbum = (page: Page, tripId: string) =>
  page.evaluate(
    (id) =>
      new Promise<boolean>((resolve, reject) => {
        const opening = indexedDB.open('surmai-offline');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction('kv').objectStore('kv').getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve(reading.result.some((saved) => saved?.trip?.id === id && saved.albums?.length > 0));
          };
        };
      }),
    tripId
  );

test.describe('Trip photos', () => {
  test('adds an album, shows its photos on their days, and removes it', async ({
    page,
    user,
    createUser,
    createTrip,
    signIn,
    api,
  }) => {
    const ben = await createUser('Ben');
    const trip = await createTrip({ name: 'Lisbon', startDate: isoDay(1), endDate: isoDay(3) });
    await api.updateRecord('trips', trip.id, { collaborators: [ben.id] });
    const album = await immichAlbum(page, 'Lisbon in spring', [
      ...photosOf(2, 40),
      ...photosOf(3, 1, 'VIDEO'),
      ...photosOf(20, 2),
    ]);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await expect(page.getByText('Nothing planned')).toHaveCount(3);

    const dialog = await openAlbums(page);
    await dialog.getByLabel('Shared link of an Immich album').fill(album.link);
    await dialog.getByRole('button', { name: 'Look up album' }).click();
    const preview = dialog.getByTestId('album-preview');
    await expect(preview).toContainText('Lisbon in spring');
    await expect(preview).toContainText('43 photos');
    await expect(preview).toContainText(
      'That is Test User and Ben, and any traveler on the trip with a Surmai account.'
    );
    // Nothing is shared by looking
    expect((await api.listRecords('trip_albums', { filter: `trip="${trip.id}"` })).totalItems).toBe(0);
    await dialog.getByRole('button', { name: 'Add to trip' }).click();
    await expect(dialog.getByText('Added by Test User from 127.0.0.1')).toBeVisible();
    await page.keyboard.press('Escape');

    // One row, with the rest behind a number
    const days = page.getByRole('group', { name: /^Photos of/ });
    await expect(days).toHaveCount(2);
    await expect(page.getByText('Nothing planned')).toHaveCount(1);
    await expect(days.first().locator('img').first()).toBeVisible();
    await expect(days.first().getByRole('button', { name: /more photos$/ })).toBeVisible();
    await expect(days.last().getByRole('button', { name: /^Video/ })).toBeVisible();

    // Photos of days the itinerary does not show wait at the end
    const other = page.getByRole('button', { name: /Other photos/ });
    await expect(other).toContainText('2 from days not shown here');
    await expect(other).toHaveAttribute('aria-expanded', 'false');
    await other.click();
    await expect(page.getByRole('button', { name: /^Photo,/ }).last()).toBeVisible();

    await openAlbums(page);
    await dialog.getByRole('button', { name: 'Remove Lisbon in spring' }).click();
    await dialog.getByRole('button', { name: 'Remove album' }).click();
    await expect(dialog.getByRole('listitem')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(days).toHaveCount(0);
    await expect(page.getByText('Nothing planned')).toHaveCount(3);
  });

  test('the first page of a trip says which album it has, or that it can have one', async ({
    page,
    user,
    createUser,
    createTrip,
    signIn,
    api,
    browser,
  }) => {
    const ben = await createUser('Ben');
    const trip = await createTrip();
    const album = await immichAlbum(page, 'Lisbon in spring', photosOf(1, 2));
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);

    const info = page.getByRole('region', { name: /Basic Information/ });
    const albums = info.getByRole('list', { name: 'Albums on this trip' });
    await expect(info.getByText('No Immich album yet')).toBeVisible();
    await info.getByRole('button', { name: 'Add an album' }).click();
    const dialog = page.getByRole('dialog', { name: 'Photo album' });
    await dialog.getByLabel('Shared link of an Immich album').fill(album.link);
    await dialog.getByRole('button', { name: 'Look up album' }).click();
    await dialog.getByRole('button', { name: 'Add to trip' }).click();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(albums).toHaveText('Lisbon in spring');
    await expect(info.getByText('No Immich album yet')).toHaveCount(0);

    // Who only travels along sees the album, and cannot change it
    const { id: profile } = await api.createRecord('traveller_profiles', {
      legalName: 'Ben',
      email: ben.email,
      ownerId: user.id,
    });
    await api.updateRecord('trips', trip.id, { travellers: [profile] });
    const bensPage = await (await browser.newContext()).newPage();
    await signIn(bensPage, ben);
    await bensPage.goto(`/trips/${trip.id}`);
    const bensInfo = bensPage.getByRole('region', { name: /Basic Information/ });
    await expect(bensInfo.getByRole('list', { name: 'Albums on this trip' })).toHaveText('Lisbon in spring');
    await expect(bensInfo.getByRole('button', { name: 'Add or remove' })).toHaveCount(0);
    await bensPage.context().close();

    await info.getByRole('button', { name: 'Add or remove' }).click();
    await dialog.getByRole('button', { name: 'Remove Lisbon in spring' }).click();
    await dialog.getByRole('button', { name: 'Remove album' }).click();
    await expect(dialog.getByRole('listitem')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(info.getByText('No Immich album yet')).toBeVisible();
  });

  test('opens a photo on the whole screen and goes through them with the keyboard', async ({
    page,
    user,
    createTrip,
    signIn,
  }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(2) });
    const album = await immichAlbum(page, 'Porto', [...photosOf(1, 2), ...photosOf(2, 1)]);
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await addAlbum(page, album.link);
    await page.keyboard.press('Escape');

    const first = page.getByRole('button', { name: /^Photo,/ }).first();
    await first.focus();
    await page.keyboard.press('Enter');
    const viewer = page.getByRole('dialog', { name: 'Photos' });
    await expect(viewer.getByText('Porto · 1 of 3')).toBeVisible();
    await expect(viewer.getByRole('img', { name: /^Photo,/ })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText('2 of 3')).toBeVisible();
    // On to the next day
    await viewer.getByRole('button', { name: 'Next photo' }).click();
    await expect(viewer.getByText('3 of 3')).toBeVisible();

    await expect.poll(() => lowContrast(page)).toEqual([]);
    expect(await namelessControls(page)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(first).toBeFocused();
  });

  for (const [shape, width, height] of [
    ['wide', 1440, 1080],
    ['tall', 1080, 1440],
  ] as const) {
    test(`fits a ${shape} photo into the window, whatever its shape`, async ({ page, user, createTrip, signIn }) => {
      const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(1) });
      const album = await immichAlbum(page, 'Porto', photosOf(1, 1));
      await page.route(/\/photos\/.*\/(thumbnail|preview)/, (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>`,
        })
      );
      await signIn(page, user);
      await page.goto(`/trips/${trip.id}#itinerary`);
      await addAlbum(page, album.link);
      await page.keyboard.press('Escape');
      await page
        .getByRole('button', { name: /^Photo,/ })
        .first()
        .click();

      const viewer = page.getByRole('dialog', { name: 'Photos' });
      const photo = viewer.getByRole('img', { name: /^Photo,/ });
      await expect(photo).toHaveJSProperty('naturalWidth', width);
      for (const size of [
        { width: 1920, height: 1080 },
        { width: 960, height: 1080 },
        { width: 1920, height: 540 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(size);
        // The picture ends where the window does, and there is nothing to scroll to
        await expect
          .poll(async () => {
            const box = await photo.boundingBox();
            return box && { width: Math.round(box.x + box.width), height: Math.round(box.y + box.height) };
          })
          .toEqual(size);
        expect(await viewer.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
      }
    });
  }

  test('says what is wrong with a link', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip();
    const locked = await immichAlbum(page, 'Locked', photosOf(1, 1));
    await locked.change({ password: true });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);

    const dialog = await openAlbums(page);
    for (const [link, message] of [
      ['lisbon', 'This is not a shared link from Immich'],
      ['https://photos.elsewhere.example/s/lisbon', 'Albums on photos.elsewhere.example cannot be used here'],
      [`${mockServices}/s/never-existed`, 'Immich does not know this link'],
      [locked.link, 'This link asks for a password'],
    ]) {
      await dialog.getByLabel('Shared link of an Immich album').fill(link);
      await page.keyboard.press('Enter');
      await expect(dialog.getByText(message)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Add to trip' })).toHaveCount(0);
    }
  });

  test('the itinerary works without Immich, and says so in one line', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(2) });
    await api.createRecord('activities', {
      trip: trip.id,
      name: 'Pena Palace',
      startDate: isoDay(1),
      endDate: isoDay(1),
    });
    const album = await immichAlbum(page, 'Sintra', photosOf(1, 1));
    // Down before Surmai has the list, which it keeps for some minutes
    await api.createRecord('trip_albums', {
      trip: trip.id,
      addedBy: user.id,
      name: 'Sintra',
      server: mockServices,
      albumId: randomUUID(),
      linkKind: 'slug',
      linkSecret: album.link.split('/').pop(),
    });
    await album.change({ down: true });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await expect(page.getByText('Pena Palace')).toBeVisible();
    await expect(page.getByText('The photos of "Sintra" cannot be shown now')).toBeVisible();
    // Nor does the app take it for its own server being away
    await expect(page.getByRole('banner').getByText('Offline')).toHaveCount(0);
  });

  test('offline, says that the photos need a connection', async ({ page, context, user, createTrip, signIn }) => {
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(2) });
    const album = await immichAlbum(page, 'Faro', photosOf(1, 1));
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await addAlbum(page, album.link);
    await page.reload();
    await expect(page.getByRole('group', { name: /^Photos of/ })).toBeVisible();
    // The trip was saved before it had the album as well, so "Available offline" is not enough
    await expect.poll(() => savedWithAlbum(page, trip.id)).toBe(true);

    await context.setOffline(true);
    await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
    await expect(page.getByText('The photos of this trip need a connection to your server.')).toBeVisible();

    // The first page still says which album it is, without offering to change it
    await page.getByRole('tab', { name: /Organization/ }).click();
    const info = page.getByRole('region', { name: /Basic Information/ });
    await expect(info.getByRole('list', { name: 'Albums on this trip' })).toHaveText('Faro');
    await expect(info.getByRole('button', { name: 'Add or remove' })).toHaveCount(0);
  });

  test('a trip under way still opens at today', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ startDate: isoDay(-12), endDate: isoDay(12) });
    const past = Array.from({ length: 12 }, (_, i) => photosOf(i - 12, 3)).flat();
    const album = await immichAlbum(page, 'Long trip', past);
    await signIn(page, user);
    // Not on the itinerary, which scrolls to today by itself and so closes the menu
    await page.goto(`/trips/${trip.id}`);
    await addAlbum(page, album.link);
    // The list arrives well after the days
    await page.route('**/photos', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.goto('about:blank');
    await page.goto(`/trips/${trip.id}#itinerary`);
    await expect(page.getByRole('group', { name: /^Photos of/ })).toHaveCount(12);
    await expect(page.locator('section[data-today] h2')).toBeInViewport();
  });

  test('says who sees photos, and what leaves with someone', async ({
    page,
    user,
    createUser,
    createTrip,
    signIn,
    api,
    browser,
  }) => {
    const ben = await createUser('Ben');
    const trip = await createTrip();
    await api.updateRecord('trips', trip.id, { collaborators: [ben.id] });
    const album = await immichAlbum(page, 'From Ben', photosOf(1, 1));
    const bensPage = await (await browser.newContext()).newPage();
    await signIn(bensPage, ben);
    await bensPage.goto(`/trips/${trip.id}`);
    await addAlbum(bensPage, album.link);
    await bensPage.context().close();

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByText('Whoever joins also sees the photos on this trip: From Ben.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: 'Delete Collaborator' }).click();
    await expect(page.getByText('The photo albums they added are taken off the trip: From Ben.')).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect
      .poll(async () => (await api.listRecords('trip_albums', { filter: `trip="${trip.id}"` })).totalItems)
      .toBe(0);
  });

  test('the home page asks for the photos of a trip that just ended', async ({ page, user, createTrip, signIn }) => {
    await createTrip({ name: 'Madeira', startDate: isoDay(-10), endDate: isoDay(-3) });
    await createTrip({ name: 'Long ago', startDate: isoDay(-60), endDate: isoDay(-50) });
    await signIn(page, user);
    await page.goto('/');

    const card = page.getByRole('region', { name: 'Back from Madeira?' });
    await card.getByRole('button', { name: 'Add your photos' }).click();
    await expect(page.getByRole('dialog', { name: 'Photo album' })).toBeVisible();
    await page.keyboard.press('Escape');

    await card.getByRole('button', { name: 'Not for this trip' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Past Trips' })).toBeVisible();
    await expect(page.getByText(/^Back from/)).toHaveCount(0);
  });

  test('fits a phone', async ({ page, user, createTrip, signIn }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(2) });
    const album = await immichAlbum(page, 'Small screen', photosOf(1, 12));
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#itinerary`);
    await addAlbum(page, album.link);
    await page.getByRole('dialog').getByRole('button').first().click();

    const day = page.getByRole('group', { name: /^Photos of/ });
    await expect(day.getByRole('button', { name: /more photos$/ })).toBeInViewport({ ratio: 1 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });

  // Everything on the page grows with it, the photos as well
  for (const size of ['standard', 'large', 'larger']) {
    test(`says how many photos do not fit, with ${size} text`, async ({ page, user, createTrip, signIn }) => {
      const trip = await createTrip({ startDate: isoDay(1), endDate: isoDay(2) });
      const album = await immichAlbum(page, 'Many', photosOf(1, 40));
      await signIn(page, user);
      await page.addInitScript((value) => localStorage.setItem('surmai-text-size', value), size);
      await page.goto(`/trips/${trip.id}#itinerary`);
      await addAlbum(page, album.link);
      await page.keyboard.press('Escape');

      const day = page.getByRole('group', { name: /^Photos of/ });
      for (const width of [1920, 1280, 1100, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const more = day.getByRole('button', { name: /more photos$/ });
        // All of it, which the edge of the row would cut off
        await expect(more).toBeInViewport({ ratio: 0.99 });
        await expect
          .poll(
            async () => (await day.getByRole('button', { name: /^Photo,/ }).count()) + Number(await more.innerText())
          )
          .toBe(40);
      }
    });
  }

  test('nothing about photos shows while they are off', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ startDate: isoDay(-10), endDate: isoDay(-3) });
    // For this page only: other tests need them on
    await page.route('**/site-settings.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), photosEnabled: false } });
    });
    const asked: string[] = [];
    page.on('request', (request) => {
      if (/\/photos$|\/albums/.test(new URL(request.url()).pathname)) asked.push(request.url());
    });
    await signIn(page, user);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Past Trips' })).toBeVisible();
    // The card is still there, to write notes
    await expect(page.getByRole('link', { name: 'Write notes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add your photos' })).toHaveCount(0);

    await page.goto(`/trips/${trip.id}`);
    const info = page.getByRole('region', { name: /Basic Information/ });
    await expect(info.getByText('Collaborators', { exact: true })).toBeVisible();
    await expect(info.getByText('Photo album')).toHaveCount(0);

    await page.goto(`/trips/${trip.id}#itinerary`);
    await expect(page.getByText('Nothing planned').first()).toBeVisible();
    await page.getByRole('button', { name: 'More trip actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Cover Image' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Photo album' })).toHaveCount(0);
    expect(asked).toEqual([]);
  });
});
