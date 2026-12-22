import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

// Trips from before a currency was always saved have costs and budgets with an
// amount and no currency. They are taken to be in the trip's, else the user's.
test.describe('An old trip with no currency on its costs', () => {
  test('opens, and shows them in the default currency', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip({ budget: { value: 2000, currency: '' } });
    const expense = await api.createRecord('trip_expenses', {
      trip: trip.id,
      name: 'Old train',
      cost: { value: 120, currency: '' },
      occurredOn: isoDay(1),
      category: 'transportation',
    });
    await api.createRecord('transportations', {
      trip: trip.id,
      type: 'train',
      origin: 'Lisbon',
      destination: 'Porto',
      departureTime: isoDay(1),
      arrivalTime: isoDay(2),
      expenseId: expense.id,
      metadata: { provider: 'CP' },
    });

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}`);
    await expect(page.getByText('of $2,000.00')).toBeVisible();
    await expect(page.getByText('$120.00').first()).toBeVisible();

    await page.getByRole('tab', { name: 'Expenses' }).click();
    const row = page.getByRole('row', { name: /Old train/ });
    await expect(row).toContainText('$120.00');
  });
});
