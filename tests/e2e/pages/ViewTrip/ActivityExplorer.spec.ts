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
    await expect(page.getByRole('button', { name: 'Add to trip: Eiffel Tower' })).toBeVisible();
  });
});
