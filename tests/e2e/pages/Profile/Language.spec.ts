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

  test('choosing a language changes the calendars and shared labels without a reload', async ({
    page,
    user,
    signIn,
  }) => {
    await signIn(page, user);
    await page.goto('/profile#basic_info');
    // On a first visit the app is drawn again once its offline copy is ready, which would hide a missing update
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await page.reload();
    await page.getByRole('combobox', { name: 'Preferred language' }).click();
    await page.getByRole('option', { name: 'German (Germany)' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE');

    await page.getByRole('link', { name: 'Sicherheit', exact: true }).click();
    await expect(page.getByLabel('Passwort ein- oder ausblenden').first()).toBeVisible();

    // The shortcut for a new trip, as opening its address would load the app again
    await page.keyboard.press('n');
    await expect(page).toHaveURL(/\/trips\/create$/);
    await page.locator('button[data-dates-input]').first().click();
    await expect(page.getByRole('columnheader', { name: 'Mo', exact: true }).first()).toBeVisible();
  });
});
