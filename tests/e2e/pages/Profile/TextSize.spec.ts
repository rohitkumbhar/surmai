import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

const phone = { width: 390, height: 844 };

const textSizeOf = (page: Page) =>
  page
    .getByRole('textbox', { name: 'Name' })
    .evaluate((field) => Number.parseFloat(getComputedStyle(field).fontSize));

/** How far the page can be scrolled sideways, which should be not at all. */
const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Text size', () => {
  test('is a step larger on a phone than on a desktop', async ({ page, user, signIn }) => {
    await signIn(page, user);
    await page.goto('/profile#basic_info');
    await expect(page.getByRole('radio', { name: 'Standard' })).toBeChecked();
    expect(await textSizeOf(page)).toBeCloseTo(13, 1);

    await page.setViewportSize(phone);
    await expect.poll(() => textSizeOf(page)).toBeCloseTo(13 * 1.125, 1);
  });

  test('can be made larger, at once and for every later visit', async ({ page, user, signIn }) => {
    await page.setViewportSize(phone);
    await signIn(page, user);
    await page.goto('/profile#basic_info');
    const standard = await textSizeOf(page);

    await page.getByRole('radiogroup', { name: 'Text size' }).getByText('Larger').click();
    await expect.poll(() => textSizeOf(page)).toBeCloseTo(standard * 1.25, 1);

    await page.reload();
    await expect(page.getByRole('radio', { name: 'Larger' })).toBeChecked();
    expect(await textSizeOf(page)).toBeCloseTo(standard * 1.25, 1);
  });

  test('keeps trips at the same time apart on the year strip', async ({ page, user, createTrip, signIn }) => {
    await createTrip({ name: 'Conference in Lisbon', startDate: isoDay(20), endDate: isoDay(30) });
    await createTrip({ name: 'Family in Porto', startDate: isoDay(24), endDate: isoDay(28) });
    await page.setViewportSize(phone);
    await page.addInitScript(() => window.localStorage.setItem('surmai-text-size', 'larger'));
    await signIn(page, user);
    await page.goto('/');

    const strip = page.getByRole('region', { name: 'Next 12 months' });
    const upper = await strip.getByRole('link', { name: /Conference in Lisbon/ }).boundingBox();
    const lower = await strip.getByRole('link', { name: /Family in Porto/ }).boundingBox();
    expect(lower!.y).toBeGreaterThanOrEqual(upper!.y + upper!.height);
  });

  test('leaves nothing off the side of a phone at the largest size', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      destinations: [{ id: 'pl-1', name: 'Reykjavik', countryName: 'Iceland' }],
    });
    await page.setViewportSize(phone);
    await page.addInitScript(() => window.localStorage.setItem('surmai-text-size', 'larger'));
    await signIn(page, user);

    for (const path of ['/', '/trips', `/trips/${trip.id}`, '/travel-board', '/travellers', '/profile#basic_info']) {
      await page.goto(path);
      await expect(page.locator('#app-header')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');
      expect(await sidewaysScroll(page), path).toBeLessThanOrEqual(0);
    }
  });
});
