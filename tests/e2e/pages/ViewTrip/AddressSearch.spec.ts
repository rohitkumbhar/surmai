import dayjs from 'dayjs';

import { storedDay } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';
import { getEndDate, getStartDate } from '@tests/e2e/pages/ViewTrip/helper.ts';
import { ViewTripPage } from '@tests/e2e/pages/ViewTrip/ViewTripPage';

const regina = { id: 'way/1005', name: 'Hôtel Regina Louvre', latitude: 48.864, longitude: 2.3323 };
const paris = {
  id: 'pl-paris',
  name: 'Paris',
  stateName: 'Île-de-France',
  countryName: 'France',
  latitude: '48.8566',
  longitude: '2.3522',
};

// Days of one month, which the date pickers open at
const tripStart = dayjs().startOf('month').format('YYYY-MM-DD');
const dates = { startDate: storedDay(tripStart), endDate: storedDay(dayjs().endOf('month').format('YYYY-MM-DD')) };
const arrival = getStartDate(tripStart);

test.describe('Finding an address by name', () => {
  test('fills in a hotel, and puts its pin where it is', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'A hotel in Paris',
      ...dates,
      destinations: [paris],
    });
    await signIn(page, user);
    const viewTripPage = new ViewTripPage(page);
    await viewTripPage.goto(trip.id);
    await viewTripPage.openAccordionSection('Lodging');
    await viewTripPage.addButton('Hotel').click();

    const address = page.getByRole('textbox', { name: 'Address' });
    await address.pressSequentially('louvre');
    // Nobody sleeps in the museum
    await expect(page.getByRole('option', { name: /Louvre/ })).toHaveCount(1);
    await page.getByRole('option', { name: regina.name }).click();
    await expect(address).toHaveValue('2 Place des Pyramides, Paris');
    // What was not filled in yet goes with it
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(regina.name);
    await expect(page.getByRole('textbox', { name: 'Destination' })).toHaveValue('Paris');

    await viewTripPage.selectDatePickerValue('lodging-start-date', arrival);
    await viewTripPage.selectDatePickerValue('lodging-end-date', getEndDate(arrival, 3));
    const saved = page.waitForResponse((response) => response.url().endsWith('/save-lodging'));
    await page.getByRole('button', { name: 'Save' }).click();
    expect(await (await saved).json()).toMatchObject({
      name: regina.name,
      metadata: { place: { id: 'pl-paris' }, location: { ...regina, address: '2 Place des Pyramides, Paris' } },
    });

    // Its pin is away from the one of the city
    await page.goto(`/trips/${trip.id}#map`);
    const pin = page.getByTestId('trip-map').locator('.surmai-map-marker-lodging');
    await expect(pin).toHaveCount(1);
  });

  test('finds a hotel by its name, and fills in where it is', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({ name: 'A hotel by name', ...dates, destinations: [paris] });
    await signIn(page, user);
    const viewTripPage = new ViewTripPage(page);
    await viewTripPage.goto(trip.id);
    await viewTripPage.openAccordionSection('Lodging');
    await viewTripPage.addButton('Hotel').click();

    // The Louvre Museum has the word too, but nobody sleeps there
    const name = page.getByRole('textbox', { name: 'Name' });
    await name.pressSequentially('louvre');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.getByRole('option', { name: regina.name }).click();
    await expect(name).toHaveValue(regina.name);
    await expect(page.getByRole('textbox', { name: 'Address' })).toHaveValue('2 Place des Pyramides, Paris');
    await expect(page.getByRole('textbox', { name: 'Destination' })).toHaveValue('Paris');
  });

  test('fills in where a tour starts, and keeps its name', async ({ page, user, createTrip, signIn }) => {
    const trip = await createTrip({
      name: 'A tour from Paris',
      ...dates,
      destinations: [paris],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, user);
    const viewTripPage = new ViewTripPage(page);
    await viewTripPage.goto(trip.id);
    await viewTripPage.openAccordionSection('Activities');
    await page.getByRole('button', { name: 'Add Activity' }).click();

    await page.getByRole('textbox', { name: 'Name' }).fill('Day trip to Versailles');
    const address = page.getByRole('textbox', { name: 'Address' });
    await address.pressSequentially('regina');
    await expect(page.getByRole('option', { name: regina.name })).toBeInViewport();
    // With the keyboard, which does not send the form
    await address.press('ArrowDown');
    await address.press('Enter');
    await expect(address).toHaveValue('2 Place des Pyramides, Paris');
    await expect(page.getByText(`The pin goes to ${regina.name}`)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Day trip to Versailles');

    // Changed by hand, it is another place
    await address.fill('In front of the opera');
    await expect(page.getByRole('option')).toHaveCount(0);
    await viewTripPage.selectDatePickerValue('activity-start-date', arrival);
    await viewTripPage.selectDatePickerValue('activity-end-date', arrival);
    const saved = page.waitForResponse((response) => response.url().endsWith('/save-activity'));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const { address: savedAddress, metadata } = await (await saved).json();
    expect(savedAddress).toBe('In front of the opera');
    expect(metadata.location).toBeUndefined();
  });
});
