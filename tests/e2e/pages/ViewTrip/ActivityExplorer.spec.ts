import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

test.describe('Destination explorer', () => {
  test('finds things to do at a destination and adds one to the trip', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris in spring',
      startDate: isoDay(1),
      endDate: isoDay(4),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });

    await signIn(page, user);
    const viewTripPage = new ViewTripPage(page);
    await viewTripPage.goto(trip.id);
    await viewTripPage.openAccordionSection('Activities');

    const explorerRequest = page.waitForRequest(`**/api/surmai/trip/${trip.id}/explore-places`);
    await page.getByRole('link', { name: 'Explore things to do' }).click();

    // the browser sends a destination and categories, never a query
    const body = (await explorerRequest).postDataJSON();
    expect(body).toMatchObject({ destinationId: 'pl-paris' });
    expect(body).not.toHaveProperty('query');

    const results = page.getByTestId('explorer-result');
    await expect(results.filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await expect(results.filter({ hasText: 'Jardin du Luxembourg' })).toBeVisible();
    await results.filter({ hasText: 'Café de Flore' }).getByRole('button', { name: 'Café de Flore' }).first().click();
    // Its coffee is not mentioned twice
    await expect(page.getByText('Cafe (French) · Vegetarian options')).toBeVisible();
    await results.filter({ hasText: 'Eiffel Tower' }).getByRole('button', { name: 'Tour Eiffel' }).first().click();
    await expect(page.getByText('Entry fee: 36 EUR · Partly wheelchair accessible')).toBeVisible();
    await expect(page.getByTestId('trip-map').locator('.surmai-map-marker-place-result')).toHaveCount(4);

    // one category narrowed to some of its kinds
    const onlyShow = page.getByRole('combobox', { name: 'Only show' });
    await onlyShow.click();
    await page.getByRole('option', { name: 'Museums & galleries' }).click();
    await expect(results).toHaveCount(1);
    await expect(results.filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await onlyShow.press('Backspace');
    await expect(results).toHaveCount(4);
    await onlyShow.press('Escape');

    // a name nothing has, taken away with the button and then by hand
    const byName = page.getByRole('textbox', { name: 'Search by name' });
    for (const clear of [
      () => page.getByRole('button', { name: 'Clear', exact: true }).click(),
      () => byName.fill(''),
    ]) {
      await byName.fill('Atlantis');
      await byName.press('Enter');
      await expect(page.getByText('No places found')).toBeVisible();
      await clear();
      await expect(byName).toHaveValue('');
      await expect(results).toHaveCount(4);
    }

    // everything is on until it is turned off
    await expect(results.filter({ hasText: 'Café de Flore' })).toBeVisible();
    await page.getByRole('button', { name: 'Food & Drink' }).click();
    await expect(results.filter({ hasText: 'Café de Flore' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Add to trip: Louvre Museum' }).click();
    await expect(page.getByRole('button', { name: 'Added to the trip: Louvre Museum' })).toBeDisabled();

    // It is part of the plan at once, with a pin of its own
    const map = page.getByTestId('trip-map');
    await expect(page.getByTestId('trip-map-planned')).toContainText('Louvre Museum');
    await expect(map.locator('.surmai-map-marker-activity')).toHaveCount(1);
    await expect(map.locator('.surmai-map-marker-place-result').getByLabel('Louvre Museum')).toHaveCount(0);

    await viewTripPage.switchToTab('Organization');
    const organization = page.getByLabel('Organization');
    await expect(organization.getByText('Louvre Museum')).toBeVisible();
    await expect(organization.getByText('Draft')).toBeVisible();
  });

  test.describe('places to stay', () => {
    for (const [device, viewport] of Object.entries({
      'a map that fills a wide screen': { width: 1400, height: 900 },
      'a phone': { width: 390, height: 844 },
    })) {
      test(`show when asked, and are added as a lodging on ${device}`, async ({ page, user, createTrip, signIn }) => {
        const trip = await createTrip({
          name: 'Nights in Paris',
          startDate: isoDay(1),
          endDate: isoDay(4),
          destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
        });
        await page.setViewportSize(viewport);
        await signIn(page, user);
        await page.goto(`/trips/${trip.id}?stop=1#map`);

        const results = page.getByTestId('explorer-result');
        const hotel = results.filter({ hasText: 'Hôtel Regina Louvre' });
        await expect(results).toHaveCount(4);
        await expect(hotel).toHaveCount(0);
        const stays = page.getByRole('button', { name: 'Places to stay' });
        await expect(stays).toHaveAttribute('aria-pressed', 'false');
        await stays.click();
        await expect(hotel).toBeVisible();

        const fullScreen = page.getByRole('button', { name: 'Full screen' });
        if (await fullScreen.isVisible()) {
          await fullScreen.click();
        }
        await page.getByRole('button', { name: 'Add to trip: Hôtel Regina Louvre' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add Lodging' });
        await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Hôtel Regina Louvre');
        await expect(dialog.getByRole('textbox', { name: 'Address' })).toHaveValue('2 Place des Pyramides, Paris');
        await expect(dialog.getByTestId('lodging-start-date')).toContainText(/\b(3:00 PM|15:00)/i);
        await expect(dialog.getByTestId('lodging-end-date')).toContainText(/\b11:00/);
        // Nothing of the map lies over the form
        await dialog.getByRole('textbox', { name: 'Confirmation Code' }).click();

        const saved = page.waitForResponse((response) => response.url().endsWith('/save-lodging'));
        await dialog.getByRole('button', { name: 'Save' }).click();
        const { startDate, endDate, metadata } = await (await saved).json();
        expect(startDate).toContain(`${isoDay(1).slice(0, 10)} 15:00`);
        expect(endDate).toContain(`${isoDay(4).slice(0, 10)} 11:00`);
        expect(metadata).toMatchObject({ place: { id: 'pl-paris' }, location: { id: 'way/1005' } });

        // It is part of the plan at once, with a pin of its own
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('button', { name: 'Added to the trip: Hôtel Regina Louvre' })).toBeDisabled();
        await expect(page.getByTestId('trip-map').locator('.surmai-map-marker-lodging')).toHaveCount(1);
      });
    }
  });

  for (const [device, viewport] of Object.entries({
    'a wide screen': { width: 1400, height: 900 },
    'a phone': { width: 390, height: 844 },
  })) {
    test(`shows which pin a place in the list is, on ${device}`, async ({ page, user, createTrip, signIn }) => {
      const trip = await createTrip({
        name: 'Paris pins',
        startDate: isoDay(1),
        endDate: isoDay(3),
        destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
      });
      await page.setViewportSize(viewport);
      await signIn(page, user);
      await page.goto(`/trips/${trip.id}#map`);

      const map = page.getByTestId('trip-map');
      const selected = map.locator('.surmai-map-marker-selected');
      const popup = map.locator('.leaflet-popup');
      const card = (name: string) => page.getByTestId('explorer-result').filter({ hasText: name });
      await card('Louvre Museum').getByText('Louvre Museum').click();

      // One pin stands out, with its details open, and nothing covers it
      await expect(popup).toContainText('Louvre Museum');
      await expect(selected).toHaveCount(1);
      await expect(selected.getByLabel('Louvre Museum')).toBeVisible();
      await expect(card('Louvre Museum')).toHaveAttribute('data-selected', 'true');
      await expect(map.locator('.surmai-map-marker-place-result:not(.surmai-map-marker-selected)').first()).toHaveCSS(
        'opacity',
        '0.4'
      );
      await expect(async () => {
        const pin = (await selected.boundingBox())!;
        const details = (await popup.boundingBox())!;
        const panel = (await map.locator('[data-explorer-panel]').boundingBox())!;
        const covers = (box: typeof pin) =>
          box.x < panel.x + panel.width &&
          box.x + box.width > panel.x &&
          box.y < panel.y + panel.height &&
          box.y + box.height > panel.y;
        expect(covers(pin)).toBe(false);
        expect(covers(details)).toBe(false);
      }).toPass();

      // Picking it again changes nothing, and another one takes its place
      await card('Louvre Museum').getByText('Louvre Museum').click();
      await expect(popup).toContainText('Louvre Museum');
      await expect(selected).toHaveCount(1);
      await card('Jardin du Luxembourg').getByText('Jardin du Luxembourg').click();
      await expect(popup).toContainText('Jardin du Luxembourg');
      await expect(popup).toHaveCount(1);
      await expect(card('Louvre Museum')).not.toHaveAttribute('data-selected');

      // Closing the details lets go of the place
      await popup.getByRole('button', { name: 'Close popup' }).click();
      await expect(selected).toHaveCount(0);

      // and a pin picks its place in the list
      await map.locator('.surmai-map-marker-place-result', { has: page.getByLabel('Jardin du Luxembourg') }).click();
      await expect(card('Jardin du Luxembourg')).toHaveAttribute('data-selected', 'true');
      await expect(popup).toContainText('Jardin du Luxembourg');
    });
  }

  test('the results can be pulled up on a phone', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris sheet',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    const louvre = page.getByTestId('explorer-result').filter({ hasText: 'Louvre Museum' });
    await expect(louvre).toBeVisible();

    const panel = page.locator('[data-explorer-panel]');
    const top = async () => Math.round((await panel.boundingBox())!.y);
    const pull = async (by: number) => {
      const handle = (await page.getByRole('button', { name: /Show more (results|map)/ }).boundingBox())!;
      const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + by, { steps: 8 });
      // Held still before letting go, so it is no flick
      await page.waitForTimeout(150);
      await page.mouse.up();
    };
    // Clicked while the sheet still slides, Playwright scrolls the page to find what it moves away from
    const settled = () =>
      panel.evaluate(async (sheet) => void (await Promise.allSettled(sheet.getAnimations().map((a) => a.finished))));

    // Once the page has come to rest
    let half = 0;
    await expect(async () => {
      const before = half;
      half = await top();
      expect(half).toBe(before);
    }).toPass();

    await pull(-250);
    await expect.poll(top).toBeLessThan(170);
    await settled();

    // Picking a place makes room for the map again
    await louvre.getByText('Louvre Museum').click();
    await expect.poll(top).toBe(half);
    await expect(page.locator('.leaflet-popup')).toContainText('Louvre Museum');

    await pull(300);
    await expect.poll(top).toBeGreaterThan(700);
    await settled();

    // and without dragging
    await page.getByRole('button', { name: 'Show more results' }).click();
    await expect.poll(top).toBeLessThan(170);
    await settled();
    await page.getByRole('button', { name: 'Show more map' }).press('Enter');
    await expect.poll(top).toBe(half);
  });

  test('offers to search an area once the map is well away from the last one', async ({
    page,
    user,
    createTrip,
    signIn,
  }) => {
    const trip = await createTrip({
      name: 'Paris moves',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    await expect(page.getByTestId('explorer-result').first()).toBeVisible();
    // The map takes moves for its own for a moment after it opens
    await page.waitForTimeout(1600);

    const button = page.getByRole('button', { name: 'Search this area' });
    const map = (await page.getByTestId('trip-map').boundingBox())!;
    // From left to right and back, clear of the pins and buttons, and let go without a flick
    const drag = async (by: number) => {
      const [x, y] = [map.x + map.width / 2 - by / 2, map.y + 250];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + by, y, { steps: 10 });
      await page.waitForTimeout(150);
      await page.mouse.up();
      await page.waitForTimeout(300);
    };
    await drag(60);
    await expect(button).toBeHidden();
    // Small moves add up
    await drag(60);
    await drag(60);
    await expect(button).toBeVisible();
    // and back is back
    await drag(-120);
    await expect(button).toBeHidden();

    await drag(200);
    const searched = page.waitForRequest(`**/api/surmai/trip/${trip.id}/explore-places`);
    await button.click();
    expect((await searched).postDataJSON()).toHaveProperty('latitude');
    await expect(button).toBeHidden();
    // From here on it is about this area
    await drag(60);
    await expect(button).toBeHidden();
  });

  test('the map stays where it is moved to while details are open', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris stays',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    await page.getByTestId('explorer-result').getByText('Louvre Museum').click();
    await expect(page.locator('.leaflet-popup')).toContainText('Louvre Museum');
    // Arrived, and past the moment in which moves are the map's own
    await page.waitForTimeout(1600);

    const pin = page.locator('.surmai-map-marker-selected');
    const map = (await page.getByTestId('trip-map').boundingBox())!;
    const before = (await pin.boundingBox())!.x;
    await page.mouse.move(map.x + 30, map.y + 285);
    await page.mouse.down();
    await page.mouse.move(map.x + 330, map.y + 285, { steps: 10 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Search this area' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(Math.abs((await pin.boundingBox())!.x - before - 300)).toBeLessThan(10);
  });

  test('says when it is still getting the places', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Somewhere new',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    // The first answers are those of a server that has just been asked for a new area
    let left = 6;
    await page.route(`**/api/surmai/trip/${trip.id}/explore-places`, async (route) => {
      if (left-- > 0) {
        await route.fulfill({ json: { places: [], preparing: true } });
      } else {
        await route.continue();
      }
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    await expect(page.getByText('Getting places for Paris…')).toBeVisible();
    // and then fills in by itself
    await expect(page.getByTestId('explorer-result').filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await expect(page.getByText('Getting places for Paris…')).toBeHidden();
  });

  test('puts a place on the first day of the stay at its destination', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({
      name: 'Rome, then Paris',
      startDate: isoDay(1),
      endDate: isoDay(9),
      destinations: [
        { id: 'pl-rome', name: 'Rome', latitude: '41.9028', longitude: '12.4964' },
        { id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' },
      ],
    });
    await api.createRecord('lodgings', {
      trip: trip.id,
      type: 'hotel',
      name: 'Hotel Lutetia',
      address: '45 Boulevard Raspail',
      startDate: isoDay(5),
      endDate: isoDay(9),
      metadata: { place: { id: 'lutetia', name: 'Hotel Lutetia', latitude: '48.8511', longitude: '2.3275' } },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}?stop=2#map`);
    const saved = page.waitForRequest((request) => request.method() === 'POST' && /activit/.test(request.url()));
    await page.getByRole('button', { name: 'Add to trip: Louvre Museum' }).click();
    expect((await saved).postData()).toContain(`${isoDay(5).slice(0, 10)}T00:00:00Z`);

    // The other destination starts its own search
    await page.getByRole('button', { name: 'Rome', exact: true }).click();
    await expect(page).toHaveURL(/stop=1#map/);
    await expect(page.getByRole('button', { name: 'Rome', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('trip-map').getByText('Nothing planned yet')).toBeVisible();
  });
});
