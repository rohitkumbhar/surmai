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

  test('needs a token, and opens from this device without a server', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    request,
  }) => {
    const trip = await createTrip();
    const uploaded = await request.post('/api/collections/trip_attachments/records', {
      headers: { Authorization: user.token },
      multipart: { trip: trip.id, name: 'ticket.png', file: { name: 'ticket.png', mimeType: 'image/png', buffer: png } },
    });
    const saved = (await uploaded.json()) as { id: string; file: string };
    const address = `/api/files/trip_attachments/${saved.id}/${saved.file}`;
    expect((await request.get(address)).status()).toBe(404);

    const ticket = page.getByRole('button', { name: 'ticket.png', exact: true });
    const picture = page.getByRole('dialog').getByRole('img', { name: 'ticket.png' });
    const isLoaded = () => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#attachments`);
    await ticket.click();
    await expect.poll(isLoaded).toBe(true);
    const download = page.waitForEvent('download');
    await page.getByRole('dialog').getByRole('link', { name: 'Download' }).click();
    // Firefox goes by the name the server gives, which has a random part
    expect((await download).suggestedFilename()).toMatch(/^ticket.*\.png$/);
    await page.keyboard.press('Escape');

    // The service worker, once it is installed, has the page under its control
    // after a reload
    await expect(page.getByText(/Available offline/)).toBeVisible();
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await page.reload();
    await expect(ticket).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
    await ticket.click();
    await expect.poll(isLoaded).toBe(true);
  });
});
