import { expect } from '@playwright/test';

import { getSelectorString } from '@tests/e2e/pages/ViewTrip/helper.ts';

import type { Page } from '@playwright/test';

export class ViewTripPage {
  private page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Navigate to a specific trip page
   */
  async goto(tripId: string) {
    await this.page.goto(`/trips/${tripId}`);
  }

  /**
   * Check that the trip details are visible
   */
  async expectTripDetailsVisible(tripName: string) {
    await expect(this.page.locator('#app-header').getByText(tripName)).toBeVisible();
  }

  /**
   * Switch to a specific tab
   */
  async switchToTab(tabName: 'Organization' | 'Itinerary' | 'Map' | 'Attachments' | 'Notes') {
    await this.page.getByRole('tab', { name: tabName }).click();
  }

  /** Utility function to select a date in Mantine DatePicker  */
  async selectDatePickerValue(testId: string, value: string) {
    const dateSelector = getSelectorString(value);
    const submit = this.page.getByRole('button', { name: 'Submit Date' });

    await this.page.click(`[data-testid="${testId}"]`);
    await this.page.click(dateSelector);
    await submit.click();
    // the next field cannot be reached until the picker has closed
    await expect(submit).toBeHidden();
  }

  /**
   * Saves the open form and waits for it to close, which is what tells us the
   * record was written. A fixed wait here was the main source of flakiness.
   */
  async saveAndWaitForClose() {
    await this.page.getByRole('button', { name: 'Save' }).click();
    await expect(this.page.getByRole('button', { name: 'Save' })).toBeHidden();
  }

  async selectAirlineEntry(value: string) {
    await this.page.getByLabel('Airline').fill(value);
    const newEntry = this.page.getByRole('option', { name: 'Create New Entry' });
    const existing = this.page.getByRole('option', { name: value });
    // The options are drawn after the typing, so wait for them before deciding
    // which one to pick: a check made at once can find neither.
    await expect(newEntry.or(existing).first()).toBeVisible();

    if (await newEntry.isVisible()) {
      await newEntry.click();
    } else {
      await existing.click();
    }
  }

  /**
   * Open an accordion section in the Organization tab
   */
  async openAccordionSection(sectionName: 'Basic Information' | 'Transportation' | 'Lodging' | 'Activities') {
    // First make sure we're on the Organization tab
    await this.switchToTab('Organization');

    // Find and click the accordion section
    const accordionControl = this.page.getByRole('button', { name: new RegExp(sectionName, 'i') });
    const isExpanded = (await accordionControl.getAttribute('aria-expanded')) === 'true';

    if (!isExpanded) {
      await accordionControl.click();
    }

    // The section slides open, and everything in it moves until it stops. A
    // menu opened on the way is drawn where its entry was, so a click on one
    // of its items can miss. Mantine drops the inline height once it is open.
    const panel = this.page.getByRole('region', { name: new RegExp(sectionName, 'i') });
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate((element) => (element as HTMLElement).style.height)).toBe('');
  }

  async addCarRental(carRentalData: {
    rentalCompany: string;
    pickupLocation: string;
    dropOffLocation: string;
    pickupTime: string;
    dropOffTime: string;
    confirmationCode: string;
    cost: number;
    currencyCode: string;
  }) {
    await this.openAccordionSection('Transportation');

    // Click the Add Transportation button
    const transportationMenu = this.page.getByTestId('add-transportation-button');
    await transportationMenu.scrollIntoViewIfNeeded();
    await transportationMenu.click();

    await this.page.getByRole('menuitem', { name: 'Car Rental' }).click();
    await this.page.getByLabel('Rental Company').fill(carRentalData.rentalCompany);
    await this.page.getByLabel('Pickup Location').fill(carRentalData.pickupLocation);

    await this.selectDatePickerValue('pickup-time', carRentalData.pickupTime);

    await this.page.getByLabel('Drop Off Location').fill(carRentalData.dropOffLocation);
    await this.page.getByLabel('Confirmation Code').fill(carRentalData.confirmationCode);
    await this.page.getByLabel('Cost').fill(carRentalData.cost.toString());

    await this.selectDatePickerValue('drop-off-time', carRentalData.dropOffTime);

    await this.page.getByRole('textbox', { name: 'Destination' }).click()
    await this.page.getByRole('option').first().click()

    await this.saveAndWaitForClose();
  }

  /**
   * Add a transportation to the trip
   */
  async addTransportation(transportationData: {
    type: 'Flight' | 'Train' | 'Bus' | 'Car' | 'Ferry' | 'Other';
    startDate: string;
    endDate: string;
    startLocation: string;
    endLocation: string;
    confirmationCode?: string;
    provider?: string;
    attachment?: string | { name: string; mimeType: string; buffer: Buffer };
  }) {
    // Open the transportation section
    await this.openAccordionSection('Transportation');

    // Click the Add Transportation button
    const transportationMenu = this.page.getByTestId('add-transportation-button');
    await transportationMenu.scrollIntoViewIfNeeded();
    await transportationMenu.click();

    // Select the transportation type
    await this.page.getByRole('menuitem', { name: transportationData.type }).click();

    if (transportationData.type === 'Flight') {
      await this.page.getByLabel('From').fill(transportationData.startLocation);
      await this.page.getByRole('option', { name: transportationData.startLocation }).click();

      await this.page.getByLabel('To').fill(transportationData.endLocation);
      await this.page.getByRole('option', { name: transportationData.endLocation }).click();
    } else {
      await this.page.getByLabel('From').click();
      await this.page.getByRole('option').first().click();
      await this.page.getByTestId('originAddress').fill(transportationData.startLocation);

      await this.page.getByLabel('To').click();
      await this.page.getByRole('option').first().click();
      await this.page.getByTestId('destinationAddress').fill(transportationData.endLocation);
    }

    // Fill in the dates
    await this.selectDatePickerValue('departure-time', transportationData.startDate);
    await this.selectDatePickerValue('arrival-time', transportationData.endDate);

    if (transportationData.provider) {
      const providerLabel = transportationData.type === 'Flight' ? 'Airline' : 'Provider';
      await this.page.getByLabel(providerLabel).fill(transportationData.provider);
      if (providerLabel === 'Airline') {
        await this.selectAirlineEntry(transportationData.provider);
      }
    }

    if (transportationData.confirmationCode) {
      const providerLabel = transportationData.type === 'Flight' ? 'Confirmation Code' : 'Reservation';
      await this.page.getByLabel(providerLabel).fill(transportationData.confirmationCode);
    }

    if (transportationData.attachment) {
      // The field is a dropzone, so set its file input rather than going
      // through a file chooser. Clicking "Upload" reached the button on the
      // Attachments tab behind the open form.
      await this.page
        .getByRole('dialog')
        .locator('input[type="file"]')
        .first()
        .setInputFiles(transportationData.attachment);
    }

    // Save the transportation
    await this.saveAndWaitForClose();
  }

  /**
   * Add a lodging to the trip
   */
  async addLodging(lodgingData: {
    type: string;
    name: string;
    startDate: string;
    endDate: string;
    destination: string;
    address: string;
    confirmationCode?: string;
  }) {
    // Open the lodging section
    await this.openAccordionSection('Lodging');

    // Click the Add Lodging button
    await this.page.getByTestId('add-lodging-button').click();
    await this.page.getByRole('menuitem', { name: lodgingData.type }).click();

    // Fill in the name
    await this.page.getByLabel('Name').fill(lodgingData.name);

    // Fill in the location
    await this.page.getByLabel('Address').fill(lodgingData.address);

    if (lodgingData.confirmationCode) {
      await this.page.getByLabel('Confirmation Code').fill(lodgingData.confirmationCode);
    }

    // Fill in the dates
    await this.selectDatePickerValue('lodging-start-date', lodgingData.startDate);
    await this.selectDatePickerValue('lodging-end-date', lodgingData.endDate);

    await this.page.getByRole('textbox', { name: 'Destination' }).click();
    await this.page.getByRole('option').first().click();

    // Save the lodging
    await this.page.getByRole('button', { name: 'Save' }).click();
  }

  /**
   * Add an activity to the trip
   */
  async addActivity(activityData: {
    name: string;
    startDate: string;
    endDate: string;
    address: string;
    destinationName: string;
    description?: string;
  }) {
    // Open the activities section
    await this.openAccordionSection('Activities');

    // Click the Add Activity button
    await this.page.getByRole('button', { name: 'Add Activity' }).click();

    // Fill in the name
    await this.page.getByLabel('Name').fill(activityData.name);

    // Fill in the dates
    await this.selectDatePickerValue('activity-start-date', activityData.startDate);
    await this.selectDatePickerValue('activity-end-date', activityData.endDate);

    // Fill in the location
    await this.page.getByLabel('Address').fill(activityData.address);

    // Fill in notes if provided
    if (activityData.description) {
      await this.page.getByLabel('Description').fill(activityData.description);
    }

    await this.page.getByRole('textbox', { name: 'Destination' }).click();
    await this.page.getByRole('option').first().click();

    // Save the activity
    await this.page.getByRole('button', { name: 'Save', exact: true }).click();
  }

  /**
   * Add a note to the trip
   */
  async addNote(noteText: string) {
    // Switch to the Notes tab
    await this.switchToTab('Notes');

    // Click the Add Note button
    await this.page.getByLabel('Add Notes').click();

    // Fill in the note text
    await this.page.locator('[class="tiptap ProseMirror"]').fill(noteText);

    // Save the note
    await this.page.getByTestId('save-notes-btn').click();
  }

  /**
   * Check that an attachment is visible in the Attachments tab
   */
  async checkAttachmentVisible(attachmentName: string) {
    // Switch to the Attachments tab
    await this.switchToTab('Attachments');

    // Check that the attachment is visible
    await expect(this.page.getByText(attachmentName)).toBeVisible();
  }
}
