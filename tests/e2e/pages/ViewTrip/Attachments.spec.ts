import { expect, test } from '@tests/e2e/fixtures/test';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/v37fwAJ+wP9BUNFygAAAABJRU5ErkJggg==',
  'base64'
);

test.describe('Attachments', () => {
  test('opens a file renamed without its extension', async ({ page, user, createTrip, signIn, request }) => {
    const trip = await createTrip();
    const uploaded = await request.post('/api/collections/trip_attachments/records', {
      headers: { Authorization: user.token },
      multipart: {
        trip: trip.id,
        name: 'ticket.png',
        file: { name: 'ticket.png', mimeType: 'image/png', buffer: png },
      },
    });
    expect(uploaded.ok()).toBe(true);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#attachments`);
    await page.getByRole('button', { name: 'Rename' }).click();
    const name = page.getByRole('textbox', { name: 'File name' });
    await name.fill('Boarding pass');
    await name.press('Enter');
    await page.getByRole('button', { name: 'Boarding pass', exact: true }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('img', { name: 'Boarding pass.png' })).toBeVisible();
    await expect(dialog.getByText('Unable to render this file')).toBeHidden();
    await expect(dialog.getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'Boarding pass.png');
  });
});
