import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

const jfk = {
  id: 'ap-jfk',
  name: 'John F Kennedy International',
  iataCode: 'JFK',
  latitude: '40.6398',
  longitude: '-73.7789',
};
const cdg = { id: 'ap-cdg', name: 'Charles de Gaulle', iataCode: 'CDG', latitude: 49.0128, longitude: 2.55 };

test.describe('Trip map', () => {
  test('shows the entries with coordinates on the map and lists the rest', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({
      name: 'Paris by air',
      startDate: isoDay(1),
      endDate: isoDay(5),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });

    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'flight',
      origin: 'JFK',
      destination: 'CDG',
      departureTime: isoDay(1),
      arrivalTime: isoDay(2),
      metadata: { origin: jfk, destination: cdg, provider: { name: 'Air France' } },
    });
    await api.createRecord('lodgings', {
      trip: trip.id,
      type: 'hotel',
      name: 'Hotel Lutetia',
      address: '45 Boulevard Raspail',
      startDate: isoDay(2),
      endDate: isoDay(5),
      metadata: { place: { id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' } },
    });
    await api.createRecord('activities', {
      trip: trip.id,
      name: 'Picnic somewhere nice',
      address: 'Unknown',
      startDate: isoDay(3),
      endDate: isoDay(3),
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await new ViewTripPage(page).switchToTab('Map');

    const map = page.getByTestId('trip-map');
    // The whole trip: the way there, and one pin for all there is in Paris
    await expect(map.locator('path.surmai-map-route')).toHaveCount(1);
    await expect(map.locator('.surmai-map-marker-transportation')).toHaveCount(1);
    await expect(map.locator('.surmai-map-stop')).toHaveText(['1Paris']);
    await expect(map.locator('.surmai-map-marker-lodging')).toHaveCount(0);
    await expect(map.locator('.leaflet-control-attribution')).toContainText('Test tiles');
    const route = page.getByTestId('trip-map-route').getByRole('listitem');
    await expect(route).toHaveCount(2);
    await expect(route.nth(0)).toContainText('John F Kennedy International → Charles de Gaulle');
    await expect(route.nth(1)).toContainText('Hotel Lutetia');

    // the activity has no place, so it is listed rather than dropped
    const unplaced = page.getByTestId('trip-map-unplaced');
    await expect(unplaced).toContainText('Not on the map');
    await expect(unplaced).toContainText('Picnic somewhere nice');

    // Its pin opens a destination, and what is planned there has pins of its own
    await map.locator('.surmai-map-stop').click();
    await expect(page.getByRole('button', { name: 'Paris', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(map.locator('.surmai-map-marker-lodging')).toHaveCount(1);
    await expect(map.locator('.surmai-map-stop')).toHaveCount(0);

    // Picked in the list, the pin's popup names the entry and links to it
    await page.getByTestId('trip-map-planned').getByText('Hotel Lutetia').click();
    const popup = map.locator('.leaflet-popup');
    await expect(popup).toContainText('Hotel Lutetia');

    // and the way back to the whole trip
    await page.getByRole('button', { name: 'Whole trip' }).click();
    await expect(route).toHaveCount(2);
    await page.reload();
    await expect(route).toHaveCount(2);
    await route.nth(1).getByRole('button').click();
    await page.getByTestId('trip-map-planned').getByText('Hotel Lutetia').click();
    await popup.getByRole('link', { name: 'Open in trip' }).click();

    await expect(page).toHaveURL(/section=lodging/);
    await expect(page.getByRole('tab', { name: 'Organization' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Hotel Lutetia').first()).toBeVisible();
  });

  test('fills the screen, and shows more of the map without the list', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris large',
      startDate: isoDay(1),
      endDate: isoDay(2),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await signIn(page, user);
    // A trip to one place opens there
    await page.goto(`/trips/${trip.id}#map`);
    await expect(page.getByRole('button', { name: 'Paris', exact: true })).toHaveAttribute('aria-pressed', 'true');

    const map = page.getByTestId('trip-map');
    await page.getByRole('button', { name: 'Full screen' }).click();
    const size = page.viewportSize()!;
    await expect.poll(async () => (await map.boundingBox())!.width).toBe(size.width);
    await expect.poll(async () => (await map.boundingBox())!.height).toBe(size.height);
    await page.getByRole('button', { name: 'Hide the list' }).click();
    await expect(page.getByRole('button', { name: 'Paris', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Show the list' }).click();
    await expect(page.getByRole('button', { name: 'Paris', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await map.boundingBox())!.width).toBeLessThan(size.width);
  });

  test('is there without the explorer, only with nothing to add', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris without exploring',
      startDate: isoDay(1),
      endDate: isoDay(2),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await page.route('**/site-settings.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), placesExplorerEnabled: false } });
    });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    await expect(page.getByText('In your plan')).toBeVisible();
    await expect(page.getByText('Things to do')).toHaveCount(0);
  });

  test('says what to add when the trip has no entries', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: 'Empty trip', startDate: isoDay(1), endDate: isoDay(2) });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);

    await expect(page.getByTestId('trip-map').locator('.leaflet-container')).toBeVisible();
    await expect(page.getByText('Add transportation, lodging or activities to see them on the map.')).toBeVisible();
  });

  test('shows where the device is, and offers to search there', async ({ page, context, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'Paris on foot',
      startDate: isoDay(1),
      endDate: isoDay(3),
      destinations: [{ id: 'pl-paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522' }],
    });
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 48.8738, longitude: 2.295, accuracy: 30 });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    const map = page.getByTestId('trip-map');
    await page.getByTestId('explorer-result').getByText('Louvre Museum').click();
    await expect(map.locator('.leaflet-popup')).toContainText('Louvre Museum');
    await expect(map.locator('.surmai-map-me')).toHaveCount(0);

    await page.getByRole('button', { name: 'Show where I am' }).click();
    await expect(map.locator('.surmai-map-me')).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Search this area' })).toBeVisible();
    // What was picked elsewhere is let go of
    await expect(map.locator('.surmai-map-marker-selected')).toHaveCount(0);
  });

  test('says why it cannot show where the device is', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: 'Nowhere to be seen', startDate: isoDay(1), endDate: isoDay(3) });
    await page.addInitScript(() => {
      navigator.geolocation.watchPosition = (_, failed) => {
        setTimeout(() => failed!({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError));
        return 1;
      };
    });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);
    const button = page.getByRole('button', { name: 'Show where I am' });
    await button.click();
    await expect(page.getByText('Allow this site to use your location in the settings of your browser.')).toBeVisible();
    await expect(button).toBeEnabled();

    // Plain http, as on many home networks
    await page.evaluate(() => Object.defineProperty(globalThis, 'isSecureContext', { value: false }));
    await button.click();
    await expect(page.getByText('Browsers only share it with sites opened over HTTPS.')).toBeVisible();
  });
});
