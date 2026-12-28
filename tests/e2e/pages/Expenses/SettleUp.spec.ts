import { readFile } from 'node:fs/promises';

import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

test.describe('Settling up', () => {
  test('says who pays whom, and saves the payers that were missing', async ({ page, user, api, createTrip, signIn }) => {
    const ada = (await api.createTravellerProfile(user, { legalName: 'Ada Lovelace' })).id as string;
    const alan = (await api.createTravellerProfile(user, { legalName: 'Alan Turing' })).id as string;
    const trip = await createTrip({ travellers: [ada, alan] });
    const spend = (name: string, value: number, paidBy = '') =>
      api.createRecord('trip_expenses', {
        trip: trip.id,
        name,
        cost: { value, currency: 'USD' },
        occurredOn: isoDay(1),
        paidBy,
      });
    await spend('Flights', 300, ada);
    await spend('Hotel', 500, alan);
    const taxi = await spend('Taxi', 40);
    const lunch = await spend('Lunch', 60);

    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#expenses`);
    await page.getByRole('button', { name: 'Settle up' }).click();
    const report = page.getByRole('dialog', { name: 'Settle up' });
    await expect(report.getByRole('listitem')).toHaveText('Ada Lovelace pays Alan Turing$100.00');

    // Ada takes a quarter, Alan the rest
    await report.getByText('Percentages').click();
    await report.getByRole('textbox', { name: 'Share of Ada Lovelace' }).fill('25');
    await expect(report.getByText('The shares add up to 75%')).toBeVisible();
    await report.getByRole('button', { name: 'Use the remaining 75%' }).click();
    await expect(report.getByRole('listitem')).toHaveText('Alan Turing pays Ada Lovelace$100.00');

    await expect(report.getByText('2 expenses have no payer ($100.00)')).toBeVisible();
    await report.getByRole('button', { name: 'Choose payers' }).click();
    await report.getByRole('combobox', { name: 'Who paid for Taxi?' }).click();
    await page.getByRole('option', { name: 'Ada Lovelace' }).click();
    await report.getByRole('combobox', { name: 'Who paid for Lunch?' }).click();
    await page.getByRole('option', { name: 'Alan Turing' }).click();
    await report.getByRole('button', { name: 'Save 2 payers' }).click();
    await expect(report.getByText('Payers saved to 2 expenses')).toBeVisible();
    // 900 in all, 225 of it Ada's, who paid 340
    await expect(report.getByRole('listitem')).toHaveText('Alan Turing pays Ada Lovelace$115.00');
    const saved = await api.listRecords('trip_expenses', { filter: `trip="${trip.id}"` });
    const payer = (id: unknown) => saved.items.find((item: { id?: unknown }) => item.id === id) as { paidBy?: string };
    expect([payer(taxi.id).paidBy, payer(lunch.id).paidBy]).toEqual([ada, alan]);

    const csv = page.waitForEvent('download');
    await report.getByRole('button', { name: 'Download CSV' }).click();
    expect(await readFile(await (await csv).path(), 'utf8')).toContain('"Alan Turing","Ada Lovelace",115,"USD"');
    const pdf = page.waitForEvent('download');
    await report.getByRole('button', { name: 'Download PDF' }).click();
    expect((await pdf).suggestedFilename()).toBe(`${trip.name}_Settle_up.pdf`);
  });

  test('asks about payers that are not saved yet', async ({ page, user, api, createTrip, signIn }) => {
    const ada = (await api.createTravellerProfile(user, { legalName: 'Ada Lovelace' })).id as string;
    const alan = (await api.createTravellerProfile(user, { legalName: 'Alan Turing' })).id as string;
    const trip = await createTrip({ travellers: [ada, alan] });
    await api.createRecord('trip_expenses', { trip: trip.id, name: 'Taxi', cost: { value: 40, currency: 'USD' } });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#expenses`);
    await page.getByRole('button', { name: 'Settle up' }).click();
    const report = page.getByRole('dialog', { name: 'Settle up' });
    await expect(report.getByText('Nobody owes anything')).toBeVisible();
    await report.getByRole('button', { name: 'Choose payers' }).click();
    await report.getByRole('combobox', { name: 'Who paid for Taxi?' }).click();
    await page.getByRole('option', { name: 'Ada Lovelace' }).click();
    await expect(report.getByRole('listitem').first()).toHaveText('Alan Turing pays Ada Lovelace$20.00');

    await report.locator('.mantine-Modal-close').click();
    const question = page.getByRole('dialog', { name: 'Save the payers you chose?' });
    await question.getByRole('button', { name: 'Save' }).click();
    await expect(report).toBeHidden();
    await expect(page.getByRole('row', { name: /Taxi/ })).toContainText('Paid by Ada Lovelace');
  });

  test('is not there for a trip with one traveler', async ({ page, user, api, createTrip, signIn }) => {
    const ada = (await api.createTravellerProfile(user, { legalName: 'Ada Lovelace' })).id as string;
    const trip = await createTrip({ travellers: [ada] });
    await signIn(page, user);
    await page.goto(`/trips/${trip.id}#expenses`);
    await expect(page.getByRole('button', { name: 'Add Expense' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Settle up' })).toBeHidden();
  });
});
