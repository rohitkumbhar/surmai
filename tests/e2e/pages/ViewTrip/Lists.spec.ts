import dayjs from 'dayjs';

import { isoDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { Page } from '@playwright/test';

const open = async (page: Page, tripId: string) => {
  await page.goto(`/trips/${tripId}#notes`);
  await expect(page.getByRole('button', { name: 'Trip notes' })).toBeVisible();
};

/** A list as its heading names it, such as To-do. */
const fold = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^${title}`) });

const add = async (page: Page, box: string, text: string) => {
  await page.getByRole('textbox', { name: box }).fill(text);
  await page.getByRole('textbox', { name: box }).press('Enter');
};

test.describe('Lists on the Notes tab', () => {
  test('adds and ticks things to pack, and remembers what was folded', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip();
    await signIn(page, user);
    await open(page, trip.id);

    // A list nothing was added to starts folded
    await expect(fold(page, 'Packing')).toHaveAttribute('aria-expanded', 'false');
    await fold(page, 'Packing').click();
    await add(page, 'Add something to pack', 'Socks x5');
    await add(page, 'Add something to pack', 'Plug adapter');
    const packing = page.getByRole('list', { name: 'Packing' });
    await expect(packing.getByRole('listitem')).toHaveText([/Socks × 5/, /Plug adapter/]);

    await packing.getByRole('checkbox', { name: 'Plug adapter' }).check();
    await expect(fold(page, 'Packing')).toContainText('1 of 2 packed');
    await expect
      .poll(async () => {
        const { items } = await api.listRecords('trip_list_items', { filter: `trip="${trip.id}"`, sort: 'position' });
        return items.map(({ name, quantity, done, kind }) => ({ name, quantity, done, kind }));
      })
      .toEqual([
        { name: 'Socks', quantity: 5, done: false, kind: 'packing' },
        { name: 'Plug adapter', quantity: 0, done: true, kind: 'packing' },
      ]);

    await fold(page, 'Trip notes').click();
    await page.reload();
    await expect(packing.getByRole('checkbox', { name: 'Plug adapter' })).toBeChecked();
    await expect(fold(page, 'Trip notes')).toHaveAttribute('aria-expanded', 'false');
    await expect(fold(page, 'To-do')).toHaveAttribute('aria-expanded', 'false');

    await fold(page, 'Packing').click();
    await expect(packing).toBeHidden();
  });

  test('gives a to-do a person and a day, and shows it on the home page', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const maya = await api.createTravellerProfile(user, { legalName: 'Maya Rivera' });
    const trip = await createTrip({ travellers: [maya.id as string], startDate: isoDay(20), endDate: isoDay(25) });
    await api.createRecord('trip_list_items', { trip: trip.id, kind: 'todo', name: 'Insurance', due: isoDay(-1) });
    await signIn(page, user);
    await open(page, trip.id);

    const todos = page.getByRole('list', { name: 'To-do' });
    await expect(todos.getByText(/^Overdue/)).toBeVisible();
    await todos.getByRole('button', { name: 'Edit Insurance' }).click();
    const form = page.getByRole('form', { name: 'Edit Insurance' });
    await form.getByLabel('Name').fill('Renew the insurance');
    await form.getByRole('combobox', { name: 'Who' }).click();
    await page.getByRole('option', { name: 'Maya Rivera' }).click();
    await form.getByLabel('Due').fill(dayjs().add(3, 'day').format('MMMM D, YYYY'));
    await form.getByRole('button', { name: 'Save' }).click();

    const row = todos.getByRole('listitem').filter({ hasText: 'Renew the insurance' });
    await expect(row).toContainText('Maya Rivera');
    await expect(row).toContainText(`Due ${dayjs().add(3, 'day').format('MMM D, YYYY')}`);

    await page.goto('/');
    const due = page.getByRole('group', { name: 'To-dos due soon' });
    await expect(due.getByText('Renew the insurance')).toBeVisible();
    await due.getByRole('link', { name: 'Open list' }).click();
    await todos.getByRole('checkbox', { name: 'Renew the insurance' }).check();
    await expect(fold(page, 'To-do')).toContainText('1 of 1 done');
  });

  test('deletes an entry and brings it back', async ({ page, user, createTrip, signIn, api }) => {
    const trip = await createTrip();
    for (const [position, name] of ['First', 'Second', 'Third'].entries()) {
      await api.createRecord('trip_list_items', { trip: trip.id, kind: 'todo', name, position, notes: `${name} note` });
    }
    await signIn(page, user);
    await open(page, trip.id);

    const rows = page.getByRole('list', { name: 'To-do' }).getByRole('listitem');
    await page.getByRole('button', { name: 'Delete Second' }).click();
    await expect(rows).toHaveText([/First/, /Third/]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveText([/First/, /SecondSecond note/, /Third/]);
  });

  test('keeps a packing list per person, and copies it to the next trip', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const maya = await api.createTravellerProfile(user, { legalName: 'Maya Rivera' });
    const leo = await api.createTravellerProfile(user, { legalName: 'Leo Rivera' });
    const last = await createTrip({
      name: 'Porto last year',
      travellers: [maya.id as string, leo.id as string],
      startDate: isoDay(-300),
      endDate: isoDay(-290),
    });
    for (const item of [
      { name: 'First aid kit', done: true },
      { name: 'Rain jacket', traveller: maya.id },
      { name: 'Teddy bear', traveller: leo.id },
    ]) {
      await api.createRecord('trip_list_items', { trip: last.id, kind: 'packing', ...item });
    }
    const trip = await createTrip({ travellers: [maya.id as string] });
    await signIn(page, user);
    await open(page, trip.id);

    await page.getByRole('button', { name: 'Copy from another trip' }).click();
    const dialog = page.getByRole('dialog', { name: 'Copy a packing list' });
    await expect(dialog.getByRole('radio', { name: 'Porto last year' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Copy 3 items' }).click();
    await expect(dialog).toBeHidden();

    const people = page.getByRole('group', { name: 'Show what is for' });
    await expect(fold(page, 'Packing')).toContainText('0 of 3 packed');
    await people.getByRole('button', { name: 'Maya Rivera 0/1' }).click();
    const rows = page.getByRole('list', { name: 'Packing' }).getByRole('listitem');
    await expect(rows).toHaveText([/Rain jacket/]);

    // What is added while looking at one person's things is theirs
    await add(page, 'Add something to pack', 'Sunglasses');
    await expect(people.getByRole('button', { name: 'Maya Rivera 0/2' })).toBeVisible();
    // Leo is not on this trip, so the bear is for whoever takes it
    await people.getByRole('button', { name: 'Shared 0/2' }).click();
    await expect(rows.filter({ hasText: 'Teddy bear' })).toBeVisible();
  });

  test('turns an idea into an activity', async ({ page, user, createTrip, signIn, api }) => {
    const lisbon = { id: 'lis', name: 'Lisbon', countryName: 'Portugal', latitude: '38.72', longitude: '-9.14' };
    const trip = await createTrip({ destinations: [{ ...lisbon, timezone: 'Europe/Lisbon' }] });
    await signIn(page, user);
    await open(page, trip.id);
    await fold(page, 'Ideas').click();
    await add(page, 'Add an idea', 'https://www.example.com/tile-museum');

    const idea = page.getByRole('list', { name: 'Ideas' }).getByRole('listitem');
    await expect(idea).toContainText('example.com: tile museum');
    await expect(idea.getByRole('link', { name: 'example.com' })).toHaveAttribute(
      'href',
      'https://www.example.com/tile-museum'
    );

    await idea.getByRole('button', { name: 'Plan it' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add Activity' });
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('example.com: tile museum');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Tile museum');
    await dialog.getByRole('textbox', { name: 'Destination' }).click();
    await page.getByRole('option').first().click();
    await dialog.getByLabel('Address').fill('Rua da Madre de Deus 4');
    for (const field of ['activity-start-date', 'activity-end-date']) {
      await dialog.getByTestId(field).click();
      await page.locator(`button[aria-label="${dayjs(isoDay(2)).format('D MMMM YYYY')}"]`).click();
      await page.getByRole('button', { name: 'Submit Date' }).click();
      await expect(page.getByRole('button', { name: 'Submit Date' })).toBeHidden();
    }
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(fold(page, 'Ideas')).toContainText('1 of 1 planned');

    await idea.getByRole('link', { name: 'Planned' }).click();
    await expect(page.getByRole('article', { name: /Tile museum/ })).toBeVisible();

    // Without the activity it is an idea again
    const { items } = await api.listRecords('activities', { filter: `trip="${trip.id}"` });
    await api.deleteRecord('activities', items[0].id as string);
    await open(page, trip.id);
    await expect(idea.getByRole('button', { name: 'Plan it' })).toBeVisible();
  });

  test('lets a traveler tick what is theirs, also offline, and change nothing else', async ({
    page,
    context,
    user,
    createUser,
    createTrip,
    signIn,
    api,
  }) => {
    const reader = await createUser('traveller');
    const mine = await api.createTravellerProfile(user, { legalName: 'Reader', email: reader.email });
    const leo = await api.createTravellerProfile(user, { legalName: 'Leo Rivera' });
    const trip = await createTrip({ travellers: [mine.id as string, leo.id as string] });
    for (const [position, item] of [
      { name: 'Socks', traveller: mine.id },
      { name: 'Sunglasses', traveller: mine.id },
      { name: 'Teddy bear', traveller: leo.id },
      { name: 'First aid kit' },
    ].entries()) {
      await api.createRecord('trip_list_items', { trip: trip.id, kind: 'packing', position, ...item });
    }

    await signIn(page, reader);
    await open(page, trip.id);
    await expect(page.getByRole('checkbox', { name: 'Teddy bear' })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'First aid kit' })).toBeDisabled();
    await expect(page.getByRole('tabpanel').getByRole('button', { name: /^(Edit|Delete|Add|Copy)/ })).toHaveCount(0);
    // Nothing to read in the lists that are empty
    await expect(fold(page, 'To-do')).toHaveCount(0);

    const ticked = async () => {
      const { items } = await api.listRecords('trip_list_items', { filter: `trip="${trip.id}"`, sort: 'position' });
      return items.filter((item) => item.done).map((item) => item.name);
    };
    await page.getByRole('checkbox', { name: 'Socks' }).check();
    await expect.poll(ticked).toEqual(['Socks']);

    await expect(page.getByText(/Available offline/)).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Sunglasses' }).check();
    await expect(page.getByText('Not synced')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Not synced')).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('button', { name: 'Changes to review' })).toHaveCount(0);
    expect(await ticked()).toEqual(['Socks', 'Sunglasses']);
  });

  test('keeps notes being written while their section is folded', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip();
    await signIn(page, user);
    await open(page, trip.id);
    await page.getByRole('button', { name: 'Add Notes' }).click();
    const editor = page.locator('[class="tiptap ProseMirror"]');
    await editor.fill('Ana has the spare key');
    await fold(page, 'Trip notes').click();
    await expect(editor).toBeHidden();
    await fold(page, 'Trip notes').click();
    await expect(editor).toHaveText('Ana has the spare key');
    await page.getByTestId('save-notes-btn').click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText('Ana has the spare key')).toBeVisible();
  });

  test('ticks things off offline, and keeps what someone else did meanwhile', async ({
    page,
    context,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip();
    const socks = await api.createRecord('trip_list_items', { trip: trip.id, kind: 'packing', name: 'Socks', position: 1 });
    const hat = await api.createRecord('trip_list_items', { trip: trip.id, kind: 'packing', name: 'Hat', position: 2 });
    await signIn(page, user);
    await open(page, trip.id);
    await expect(page.getByText(/Available offline/)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Socks' })).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByRole('banner').getByText('Offline')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Socks' }).check();
    await add(page, 'Add something to pack', 'Sunscreen');
    const rows = page.getByRole('list', { name: 'Packing' }).getByRole('listitem');
    await expect(rows.filter({ hasText: 'Socks' }).getByText('Not synced')).toBeVisible();
    await expect(rows.filter({ hasText: 'Sunscreen' }).getByText('Not synced')).toBeVisible();

    // Meanwhile, someone with a connection
    await api.updateRecord('trip_list_items', socks.id as string, { name: 'Warm socks' });
    await api.updateRecord('trip_list_items', hat.id as string, { done: true });

    await context.setOffline(false);
    await expect(page.getByText('Not synced')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Warm socks' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Hat' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Sunscreen' })).not.toBeChecked();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Changes to review' })).toHaveCount(0);
    const { items } = await api.listRecords('trip_list_items', { filter: `trip="${trip.id}"`, sort: 'position' });
    expect(items.map(({ name, done }) => [name, done])).toEqual([
      ['Warm socks', true],
      ['Hat', true],
      ['Sunscreen', false],
    ]);
  });

  test('scrolls with the page, and keeps the toolbar in view in long notes', async ({
    page,
    user,
    createTrip,
    signIn,
    api,
  }) => {
    const trip = await createTrip();
    const notes = Array.from({ length: 80 }, (_, line) => `<p>Line ${line + 1}</p>`).join('');
    await api.updateRecord('trips', trip.id, { notes });
    await signIn(page, user);
    await open(page, trip.id);
    await page.getByRole('button', { name: 'Edit notes' }).click();
    const bold = page.getByRole('button', { name: 'Bold' });
    await expect(bold).toBeVisible();

    await page.getByText('Line 60', { exact: true }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    await expect(bold).toBeInViewport();
  });
});
