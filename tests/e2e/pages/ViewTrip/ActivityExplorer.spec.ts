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
    await page.getByRole('button', { name: 'Explore things to do' }).click();

    // the browser sends a destination and categories, never a query
    const body = (await explorerRequest).postDataJSON();
    expect(body).toMatchObject({ destinationId: 'pl-paris' });
    expect(body).not.toHaveProperty('query');

    const results = page.getByTestId('explorer-result');
    await expect(results.filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await expect(results.filter({ hasText: 'Jardin du Luxembourg' })).toBeVisible();
    await expect(page.getByTestId('explorer-map').locator('.surmai-map-marker-place-result')).toHaveCount(3);

    // one category narrowed to some of its kinds
    const onlyShow = page.getByRole('combobox', { name: 'Only show' });
    await onlyShow.click();
    await page.getByRole('option', { name: 'Museums & galleries' }).click();
    await expect(results).toHaveCount(1);
    await expect(results.filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await onlyShow.press('Backspace');
    await expect(results).toHaveCount(3);
    await onlyShow.press('Escape');

    // food and drink is off until asked for
    await expect(results.filter({ hasText: 'Café de Flore' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Food & Drink' }).click();
    await expect(results.filter({ hasText: 'Café de Flore' })).toBeVisible();

    await page.getByRole('button', { name: 'Add to trip: Louvre Museum' }).click();
    await expect(page.getByRole('button', { name: 'Added to the trip: Louvre Museum' })).toBeDisabled();

    await page.keyboard.press('Escape');
    const organization = page.getByLabel('Organization');
    await expect(organization.getByText('Louvre Museum')).toBeVisible();
    await expect(organization.getByText('Draft')).toBeVisible();

    // the new activity has the place's position, so it is on the trip map
    await viewTripPage.switchToTab('Map');
    await expect(page.getByTestId('trip-map').locator('.surmai-map-marker-activity')).toHaveCount(1);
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
      await page.getByRole('button', { name: 'Explore things to do' }).click();

      const map = page.getByTestId('explorer-map');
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
    await page.getByRole('button', { name: 'Explore things to do' }).click();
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
    // Once the dialog has come to rest
    let half = 0;
    await expect(async () => {
      const before = half;
      half = await top();
      expect(half).toBe(before);
    }).toPass();

    await pull(-250);
    await expect.poll(top).toBeLessThan(140);

    // Picking a place makes room for the map again
    await louvre.getByText('Louvre Museum').click();
    await expect.poll(top).toBe(half);
    await expect(page.locator('.leaflet-popup')).toContainText('Louvre Museum');

    await pull(300);
    await expect.poll(top).toBeGreaterThan(700);

    // and without dragging
    await page.getByRole('button', { name: 'Show more results' }).click();
    await expect.poll(top).toBeLessThan(140);
    await page.getByRole('button', { name: 'Show more map' }).press('Enter');
    await expect.poll(top).toBe(half);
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
    await page.getByRole('button', { name: 'Explore things to do' }).click();
    await expect(page.getByText('Getting places for Paris…')).toBeVisible();
    // and then fills in by itself
    await expect(page.getByTestId('explorer-result').filter({ hasText: 'Louvre Museum' })).toBeVisible();
    await expect(page.getByText('Getting places for Paris…')).toBeHidden();
  });

  test('opens from the map tab, above the trip map', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris weekend',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    await expect(page.getByTestId('trip-map').locator('.leaflet-container')).toBeVisible();
    await page.getByRole('button', { name: 'Explore things to do' }).click();

    // clicks reach the explorer, not the trip map underneath it
    await page.getByRole('button', { name: 'Food & Drink' }).click();
    await expect(page.getByTestId('explorer-result').filter({ hasText: 'Café de Flore' })).toBeVisible();
    await page.getByTestId('explorer-result').filter({ hasText: 'Eiffel Tower' }).getByText('Eiffel Tower').click();
    await expect(page.getByRole('button', { name: 'Add to trip: Tour Eiffel' })).toBeVisible();
  });
});
