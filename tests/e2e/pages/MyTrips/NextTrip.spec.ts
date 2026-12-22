import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

test.describe('Next trip on the home page', () => {
  test('says passports are valid only once each traveler’s was checked', async ({
    page,
    user,
    api,
    createTrip,
    signIn,
  }) => {
    const own = await api.createTravellerProfile(user, { email: user.email, legalName: 'Ada Lovelace' });
    const trip = await createTrip({ startDate: isoDay(20), endDate: isoDay(25) });
    await signIn(page, user);

    const plan = page.getByRole('region', { name: trip.name });
    const valid = plan.getByText('Passports valid for the trip');

    await page.goto('/');
    await expect(plan.getByText('Assign travelers to check their passports')).toBeVisible();
    await expect(valid).toBeHidden();

    await api.updateRecord('trips', trip.id, { travellers: [own.id] });
    await page.reload();
    await expect(plan.getByText('No passport with an expiry date for Ada Lovelace')).toBeVisible();
    await expect(valid).toBeHidden();

    await api.updateRecord('traveller_profiles', own.id as string, {
      passports: [{ id: 'passport1', number: 'X1234567', expiryDate: '2099-01-01' }],
    });
    await page.reload();
    await expect(valid).toBeVisible();
  });
});

test.describe('Up next', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('counts down to the time on the clock where it happens', async ({ page, user, api, createTrip, signIn }) => {
    const trip = await createTrip({
      startDate: isoDay(-1),
      endDate: isoDay(4),
      destinations: [{ id: 'tokyo', name: 'Tokyo', countryName: 'Japan', timezone: 'Asia/Tokyo' }],
    });
    // Three and a half hours from now, as a clock in Tokyo will show it
    const there = new Date(Date.now() + (9 + 3.5) * 60 * 60 * 1000).toISOString().replace('T', ' ');
    const activity = await api.createRecord('activities', { trip: trip.id, name: 'Sushi class', startDate: there });
    expect(activity.timezone).toBe('Asia/Tokyo');

    await signIn(page, user);
    await page.goto('/');

    await expect(page.getByRole('timer').first()).toContainText(/3\s*h/);
  });
});
