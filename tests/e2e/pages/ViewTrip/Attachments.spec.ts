import { createServer } from 'node:http';

import { expect, test } from '@tests/e2e/fixtures/test';

import type { AddressInfo } from 'node:net';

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
      multipart: {
        trip: trip.id,
        name: 'ticket.png',
        file: { name: 'ticket.png', mimeType: 'image/png', buffer: png },
      },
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

  test('keeps an HTML document inside its frame', async ({ page, user, createTrip, signIn, request }) => {
    // Someone else's server, which must not hear that the document was opened
    const asked: (string | undefined)[] = [];
    const elsewhere = createServer((asking, answer) => {
      asked.push(asking.url);
      answer.end();
    });
    await new Promise<void>((resolve) => elsewhere.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}`;

    const trip = await createTrip();
    const html = `<html><head><style>.mantine-AppShell-header { display: none !important }
        p { color: rgb(1, 2, 3) } #cover { position: fixed; inset: 0; background: white }</style></head>
      <body><p>Booking confirmed</p><script>top.document.title = 'Script ran'</script>
      <img src="${address}/pixel.png" onerror="top.document.title = 'Script ran'">
      <div id="cover"><form action="${address}/collected"><input name="password"><button>Sign in again</button></form></div>
      </body></html>`;
    const uploaded = await request.post('/api/collections/trip_attachments/records', {
      headers: { Authorization: user.token },
      multipart: {
        trip: trip.id,
        name: 'booking.html',
        file: { name: 'booking.html', mimeType: 'text/html', buffer: Buffer.from(html) },
      },
    });
    expect(uploaded.ok()).toBe(true);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#attachments`);
    await page.getByRole('button', { name: 'booking.html', exact: true }).click();

    const frame = page.getByRole('dialog').frameLocator('iframe[title="booking.html"]');
    // Its own styles apply, but only to itself
    await expect(frame.getByText('Booking confirmed')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.getByRole('banner').first()).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Download' })).toBeInViewport();

    await frame.getByRole('button', { name: 'Sign in again' }).click();
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    elsewhere.close();
    expect(await page.title()).not.toBe('Script ran');
    expect(await page.locator('iframe').getAttribute('sandbox')).not.toMatch(
      /scripts|same-origin|forms|top-navigation/
    );
  });
});
