import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

test.describe('Language', () => {
  test('dates are in the chosen language on a page opened fresh, and in English again after', async ({
    page,
    api,
    user,
    createTrip,
    signIn,
  }) => {
    const trip = await createTrip({ startDate: isoDay(3), endDate: isoDay(5) });
    const open = async (preferredLanguage: string) => {
      await api.updateRecord('users', user.id, { preferredLanguage });
      Object.assign(user.record, { preferredLanguage });
      await signIn(page, user);
      await page.goto(`/trips/${trip.id}`);
      await expect(page.locator('html')).toHaveAttribute('lang', preferredLanguage);
      // The browser remembers the language now, so this time the app starts in it
      await page.reload();
    };
    const start = new Date();
    start.setDate(start.getDate() + 3);
    const [day, number, year] = [start.getDate(), start.getMonth() + 1, start.getFullYear()];

    await open('ja-JP');
    await expect(page.getByText(`${year}年${number}月${day}日`).filter({ visible: true }).first()).toBeVisible();

    await open('de-DE');
    await expect(
      page
        .getByText(new RegExp(`\\b${day}\\. \\p{L}+\\.? ${year}`, 'u'))
        .filter({ visible: true })
        .first()
    ).toBeVisible();

    await open('en-US');
    await expect(
      page
        .getByText(new RegExp(`[A-Z][a-z]{2} ${day}, ${year}`))
        .filter({ visible: true })
        .first()
    ).toBeVisible();
  });
});
