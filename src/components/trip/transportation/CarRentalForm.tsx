import { Button, Grid, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { PlaceSelect } from '@src/components/places/PlaceSelect.tsx';
import { AttachmentsUploadField } from '@src/components/trip/attachments/AttachmentsUploadField.tsx';
import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';
import { TravellerMultiSelect } from '@src/components/trip/TravellerMultiSelect.tsx';
import { CurrencyInput } from '@src/components/util/CurrencyInput.tsx';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { saveTransportation } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type {
  Attachment,
  CarRentalFormSchema,
  Expense,
  Transportation,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';

export const CarRentalForm = ({
  trip,
  carRental,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  carRental?: Transportation;
  onSuccess: () => void;
  onCancel: () => void;
  exitingAttachments?: Attachment[];
  expenseMap?: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState<boolean>(false);

  // Get expense from map if carRental has an expenseId
  const expense = carRental?.expenseId && expenseMap ? expenseMap.get(carRental.expenseId) : undefined;

  const form = useForm<CarRentalFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      rentalCompany: carRental?.metadata?.rentalCompany,
      pickupLocation: carRental?.origin,
      dropOffLocation: carRental?.destination,
      pickupTime: carRental?.departureTime,
      dropOffTime: carRental?.arrivalTime,
      link: carRental?.link,
      confirmationCode: carRental?.metadata?.confirmationCode,
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      place: carRental?.metadata?.place,
      travellers: carRental?.travellers || [],
      bookedBy: carRental?.bookedBy,
      paidBy: expense?.paidBy,
      notes: carRental?.metadata?.notes || '',
    },
    validate: {},
  });

  // @ts-expect-error it ok
  const handleFormSubmit = async (values) => {
    setSaving(true);

    try {
      let existingExpenseId = carRental?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;

      const payload: SaveEntityPayload = {
        entityId: carRental?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Car Rental: ${values.rentalCompany}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.pickupTime),
              category: 'transportation',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          type: 'rental_car',
          origin: values.pickupLocation,
          destination: values.dropOffLocation,
          link: values.link,
          travellers: values.travellers || [],
          bookedBy: values.bookedBy || '',
          cost: { value: values.cost, currency: values.currencyCode },
          departureTime: fakeAsUtcString(values.pickupTime),
          arrivalTime: fakeAsUtcString(values.dropOffTime),
          metadata: {
            confirmationCode: values.confirmationCode,
            rentalCompany: values.rentalCompany,
            place: values.place,
            notes: values.notes,
          },
        },
      };

      await saveTransportation(trip.id, payload, files);
      onSuccess();
    } catch (error) {
      showSaveErrorNotification({ error, title: t('car_rental_creation_failed', 'Unable to create Car Rental Entry') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as UseFormReturnType<unknown>}
            propName={'place'}
            presetDestinations={trip.destinations || []}
            label={t('associated_destination', 'Destination')}
            description={t('associated_destination_desc', 'Associated Destination')}
            key={form.key('place')}
            {...form.getInputProps('place')}
          />
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'rentalCompany'}
            label={t('transportation_rental_company', 'Rental Company')}
            description={t('transportation_rental_company_desc', 'Name of the Rental Company')}
            placeholder={t('rental_company_placeholder', 'Rental company')}
            required
            key={form.key('rentalCompany')}
            {...form.getInputProps('rentalCompany')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            dropdownType="modal"
            valueFormat={getFormatDateTimeString(user)}
            name={'pickupTime'}
            label={t('transportation_pickup_time', 'Pickup Time')}
            description={t('transportation_pickup_time_desc', 'Date and time for pickup')}
            clearable
            required
            key={form.key('pickupTime')}
            {...form.getInputProps('pickupTime')}
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={dayjs(trip.endDate).endOf('day').toDate()}
            data-testid={'pickup-time'}
            submitButtonProps={{
              'aria-label': t('submit_date', 'Submit Date'),
            }}
            timePickerProps={{
              format: getTimePickerFormat(user)
            }}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            dropdownType="modal"
            valueFormat={getFormatDateTimeString(user)}
            name={'dropOffTime'}
            label={t('transportation_dropOff_time', 'Drop Off Time')}
            description={t('transportation_dropoff_time_desc', 'Date and time for drop-off')}
            clearable
            required
            key={form.key('dropOffTime')}
            {...form.getInputProps('dropOffTime')}
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={dayjs(trip.endDate).endOf('day').toDate()}
            data-testid={'drop-off-time'}
            submitButtonProps={{
              'aria-label': t('submit_date', 'Submit Date'),
            }}
            timePickerProps={{
              format: getTimePickerFormat(user)
            }}
          />
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'pickupLocation'}
            label={t('transportation_pickup_location', 'Pickup Location')}
            description={t('transportation_pickup_location_desc', 'Address of the pickup location')}
            required
            key={form.key('pickupLocation')}
            {...form.getInputProps('pickupLocation')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'dropOffLocation'}
            label={t('transportation_dropOff_location', 'Drop Off Location')}
            description={t('transportation_dropOff_location_desc', 'Address of the drop-off location')}
            required
            key={form.key('dropOffLocation')}
            {...form.getInputProps('dropOffLocation')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {' '}
          <TextInput
            name={'confirmationCode'}
            label={t('transportation_confirmation_code', 'Confirmation Code')}
            description={t('transportation_confirmation_code_desc', 'Reservation Id, Booking code etc')}
            placeholder={t('booking_code_placeholder', 'Booking or reservation code')}
            key={form.key('confirmationCode')}
            {...form.getInputProps('confirmationCode')}
          />
          <PersonSelect
            label={t('booked_by', 'Booked by')}
            tripTravellers={tripTravellers}
            key={form.key('bookedBy')}
            {...form.getInputProps('bookedBy')}
          />
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <CurrencyInput
            costKey={form.key('cost')}
            costProps={form.getInputProps('cost')}
            currencyCodeKey={form.key('currencyCode')}
            currencyCodeProps={form.getInputProps('currencyCode')}
            label={t('car_rental_cost', 'Cost')}
            description={t('car_rental_cost_desc', 'Charges for this rental')}
            payer={
              <PersonSelect
                label={t('paid_by', 'Paid by')}
                tripTravellers={tripTravellers}
                open
                key={form.key('paidBy')}
                {...form.getInputProps('paidBy')}
              />
            }
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'link'}
            label={t('link', 'Link')}
            key={form.key('link')}
            description={t('link_desc', 'Related link')}
            {...form.getInputProps('link')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TravellerMultiSelect
            tripTravellers={tripTravellers}
            value={form.getValues().travellers}
            onChange={(value) => form.setFieldValue('travellers', value)}
            formKey={form.key('travellers')}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            name={'notes'}
            label={t('notes', 'Notes')}
            description={t('general_notes', 'General notes about this entry')}
            key={form.key('notes')}
            {...form.getInputProps('notes')}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <AttachmentsUploadField files={files} setFiles={setFiles} />
        </Grid.Col>
      </Grid>

      <FormActions>
        <Button type={'submit'} w={'min-content'} loading={saving}>
          {t('save', 'Save')}
        </Button>
        <Button
          type={'button'}
          variant={'default'}
          w={'min-content'}
          onClick={() => {
            onCancel();
          }}
        >
          {t('cancel', 'Cancel')}
        </Button>
      </FormActions>
    </form>
  );
};
