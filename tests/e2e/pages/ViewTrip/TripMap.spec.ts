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
    // both ends of the flight, joined by a line, and the hotel
    await expect(map.locator('.surmai-map-marker-transportation')).toHaveCount(2);
    await expect(map.locator('.surmai-map-marker-lodging')).toHaveCount(1);
    await expect(map.locator('path.surmai-map-route')).toHaveCount(1);
    await expect(map.locator('.leaflet-control-attribution')).toContainText('Test tiles');

    // the activity has no place, so it is listed rather than dropped
    const unplaced = page.getByTestId('trip-map-unplaced');
    await expect(unplaced).toContainText('Not on the map');
    await expect(unplaced).toContainText('Picnic somewhere nice');
    await expect(map.locator('.surmai-map-marker-activity')).toHaveCount(0);

    // a pin's popup names the entry and links to it
    await map.locator('.surmai-map-marker-lodging').click();
    const popup = map.locator('.leaflet-popup');
    await expect(popup).toContainText('Hotel Lutetia');
    await expect(popup).toContainText('Hotel');
    await popup.getByRole('link', { name: 'Open in trip' }).click();

    await expect(page).toHaveURL(/section=lodging/);
    await expect(page.getByRole('tab', { name: 'Organization' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Hotel Lutetia').first()).toBeVisible();
  });

  test('says what to add when the trip has no entries', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: 'Empty trip', startDate: isoDay(1), endDate: isoDay(2) });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);

    await expect(page.getByTestId('trip-map').locator('.leaflet-container')).toBeVisible();
    await expect(page.getByText('Add transportation, lodging or activities to see them on the map.')).toBeVisible();
  });

  // Until the map and the explorer are one, only servers that already have the explorer show them
  test('is not there while the explorer is off', async ({ page, user, createTrip, signIn }) => {
    await page.route('**/site-settings.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), placesExplorerEnabled: false } });
    });
    const trip = await createTrip({ name: 'No map yet', startDate: isoDay(1), endDate: isoDay(2) });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#map`);

    // An old link to it opens the first tab
    await expect(page.getByRole('tab', { name: 'Organization' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: 'Notes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Map' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Explore things to do' })).toHaveCount(0);
  });
});
