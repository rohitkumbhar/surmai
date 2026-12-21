import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

import type { Page } from '@playwright/test';

const atHour = (dayOffset: number, hour: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString().replace('T', ' ');
};

/**
 * The backend asks FlightAware for the status, which the suite does not reach,
 * so the browser is handed what the backend would answer. The backend side is
 * covered by the Go tests in backend/routes/flight_status_test.go.
 */
const answerFlightStatus = async (page: Page) => {
  const asked: string[] = [];
  await page.route('**/api/surmai/transportations/*/flight-status', async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await route.fulfill({
      json: {
        status: 'delayed',
        departureGate: 'B12',
        departureTerminal: '2',
        departureDelayMinutes: 25,
        arrivalDelayMinutes: 20,
        checkedAt: new Date().toISOString(),
      },
    });
  });
  return asked;
};

test.describe('Flight status', () => {
  test('shows the gate and the delay of a flight on the day it flies', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ startDate: isoDay(0), endDate: isoDay(4) });
    const today = await api.createRecord('transportations', {
      trip: trip.id,
      type: 'flight',
      origin: 'JFK',
      destination: 'LHR',
      departureTime: atHour(0, 18),
      arrivalTime: atHour(1, 6),
      metadata: { flightNumber: 'AA100' },
    });
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'flight',
      origin: 'LHR',
      destination: 'JFK',
      departureTime: atHour(4, 11),
      arrivalTime: atHour(4, 14),
      metadata: { flightNumber: 'AA101' },
    });
    const asked = await answerFlightStatus(page);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);

    const status = page.getByRole('article').filter({ hasText: 'JFK → LHR' }).getByTestId('flight-status');
    await expect(status).toContainText('Delayed 25 min');
    await expect(status).toContainText('Gate B12');
    await expect(status).toContainText('Terminal 2');

    await new ViewTripPage(page).switchToTab('Itinerary');
    await expect(page.getByTestId('flight-status').first()).toContainText('Gate B12');

    // only today's flight is looked up; the one in four days is not
    expect(new Set(asked)).toEqual(new Set([`/api/surmai/transportations/${today.id}/flight-status`]));
  });

  test('shows nothing when there is no status to show', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ startDate: isoDay(0), endDate: isoDay(2) });
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'flight',
      origin: 'JFK',
      destination: 'LHR',
      departureTime: atHour(0, 18),
      arrivalTime: atHour(1, 6),
      metadata: { flightNumber: 'AA100' },
    });

    // the real backend: adsbdb, which the suite uses, has no live status
    await signIn(page, user);
    const answered = page.waitForResponse('**/api/surmai/transportations/*/flight-status');
    await page.goto(`/trips/${trip.id}`);
    expect((await answered).status()).toBe(204);
    await expect(page.getByRole('article').filter({ hasText: 'JFK → LHR' })).toBeVisible();
    await expect(page.getByTestId('flight-status')).toHaveCount(0);
  });
});
