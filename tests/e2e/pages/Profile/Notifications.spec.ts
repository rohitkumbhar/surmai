import { expect, test } from '@tests/e2e/fixtures/test';

test.describe('Notifications', () => {
  test('lists what happened with a way to it, and marks everything as read', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip({ name: 'Lisbon in spring' });
    const saved = { userId: user.id, sender: 'Surmai' };
    await api.createRecord('notifications', {
      ...saved,
      kind: 'bookings_imported',
      subject: '2 bookings added to Lisbon in spring',
      data: { count: 2, trip: 'Lisbon in spring', email: 'Your booking HX7' },
      link: `/trips/${trip.id}`,
    });
    await api.createRecord('notifications', { ...saved, subject: 'From before there were kinds', message: 'Hello' });
    await api.createRecord('notifications', {
      ...saved,
      kind: 'invitation',
      subject: 'x',
      link: 'https://evil.example',
    });

    await page.setViewportSize({ width: 320, height: 700 });
    await signIn(page, user);
    await page.goto('/');
    // The bell is there on a phone, too
    await page.getByRole('banner').getByTitle('Notifications').click();
    await page.getByRole('button', { name: /From before there were kinds/ }).click();
    await expect(page.getByText('Hello')).toBeVisible();

    await page.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeHidden();
    await expect(page.getByText('New', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: /invited you to a trip/ }).click();
    await expect(page.locator('a[href*="evil"]')).toHaveCount(0);

    await page.getByRole('button', { name: /2 bookings added to Lisbon in spring/ }).click();
    await expect(page.getByText('Email: Your booking HX7')).toBeVisible();
    await page.getByRole('link', { name: 'Open trip' }).click();
    await expect(page.locator('#app-header').getByText('Lisbon in spring')).toBeVisible();
  });
});
