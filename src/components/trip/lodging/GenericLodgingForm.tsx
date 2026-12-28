import { Button, Grid, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { AddressField } from '@src/components/places/AddressField.tsx';
import { addressFor, locationAt, locationOf } from '@src/components/places/placeAddress.ts';
import { PlaceField } from '@src/components/places/PlaceField.tsx';
import { PlaceSelect } from '@src/components/places/PlaceSelect.tsx';
import { AttachmentsUploadField } from '@src/components/trip/attachments/AttachmentsUploadField.tsx';
import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';
import { TravellerMultiSelect } from '@src/components/trip/TravellerMultiSelect.tsx';
import { CurrencyInput } from '@src/components/util/CurrencyInput.tsx';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { saveLodging } from '@src/lib/api';
import i18n from '@src/lib/i18n.ts';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type { Attachment, Expense, Lodging, LodgingFormSchema, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericLodgingForm = ({
  trip,
  type,
  lodging,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  lodging?: Lodging;
  type: string;
  onSuccess: () => void;
  onCancel: () => void;
  exitingAttachments?: Attachment[] | undefined;
  expenseMap?: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState<boolean>(false);

  // Get expense from map if lodging has an expenseId
  const expense = lodging?.expenseId && expenseMap ? expenseMap.get(lodging.expenseId) : undefined;

  const form = useForm<LodgingFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      type: type,
      name: lodging?.name,
      address: lodging?.address,
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      startDate: lodging?.startDate,
      endDate: lodging?.endDate,
      link: lodging?.link,
      confirmationCode: lodging?.confirmationCode,
      place: lodging?.metadata?.place || '',
      location: lodging?.metadata?.location,
      travellers: lodging?.travellers || [],
      bookedBy: lodging?.bookedBy,
      paidBy: expense?.paidBy,
      notes: lodging?.metadata?.notes || '',
    },
  });

  const handleFormSubmit = async (values: LodgingFormSchema) => {
    setSaving(true);

    try {
      let existingExpenseId = lodging?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;

      const payload: SaveEntityPayload = {
        entityId: lodging?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Lodging: ${values.name}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.startDate),
              category: 'lodging',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          type: type,
          name: values.name,
          address: values.address,
          startDate: fakeAsUtcString(values.startDate),
          endDate: fakeAsUtcString(values.endDate),
          confirmationCode: values.confirmationCode,
          link: values.link,
          travellers: values.travellers || [],
          bookedBy: values.bookedBy || '',
          cost: { value: values.cost, currency: values.currencyCode },
          metadata: {
            place: values.place,
            location: locationAt(values.address, values.location),
            notes: values.notes?.trim(),
          },
        },
      };

      await saveLodging(trip.id, payload, files);
      onSuccess();
    } catch (error) {
      showSaveErrorNotification({ error, title: t('lodging_save_failed', 'Unable to save Lodging') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Grid>
        <Grid.Col span={12}>
          <PlaceField
            trip={trip}
            destinationId={form.getValues().place?.id}
            only="stays"
            name={'name'}
            label={t('lodging_name', 'Name')}
            description={t('lodging_name_desc', 'Name of the hotel, residence etc')}
            placeholder={t('lodging_name_placeholder', 'Hotel, rental or home')}
            textOf={({ place }) => place.name}
            key={form.key('name')}
            {...form.getInputProps('name')}
            onPick={({ place, destination }) => {
              // The address of another hotel would not go with this name
              const address = addressFor(place, destination?.name);
              form.setFieldValue('location', locationOf(place, address));
              form.setFieldValue('address', address);
              if (!form.getValues().place && destination) {
                form.setFieldValue('place', destination);
              }
            }}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as UseFormReturnType<unknown>}
            propName={'place'}
            presetDestinations={trip.destinations || []}
            label={i18n.t('lodging_place', 'Destination')}
            description={i18n.t('lodging_place_desc', 'Associated destination')}
            key={form.key('place')}
            {...form.getInputProps('place')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <AddressField
            trip={trip}
            destinationId={form.getValues().place?.id}
            location={form.getValues().location}
            only="stays"
            label={t('lodging_address', 'Address')}
            description={t('lodging_address_desc', 'Address of the hotel, residence etc')}
            key={form.key('address')}
            {...form.getInputProps('address')}
            onPick={({ place, location, destination }) => {
              form.setFieldValue('location', location);
              if (!form.getValues().name?.trim()) {
                form.setFieldValue('name', place.name);
              }
              if (!form.getValues().place && destination) {
                form.setFieldValue('place', destination);
              }
            }}
          />
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            dropdownType="modal"
            valueFormat={getFormatDateTimeString(user)}
            name={'startDate'}
            label={t('lodging_start_date', 'Check-In')}
            description={t('lodging_start_date_desc', 'Check-In date & time')}
            clearable
            required
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={trip.endDate}
            key={form.key('startDate')}
            {...form.getInputProps('startDate')}
            data-testid={'lodging-start-date'}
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
            name={'endDate'}
            label={t('lodging_end_date', 'Check-Out')}
            description={t('lodging_end_date_desc', 'Check-Out date & time')}
            required
            clearable
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={dayjs(trip.endDate).endOf('day').toDate()}
            key={form.key('endDate')}
            {...form.getInputProps('endDate')}
            data-testid={'lodging-end-date'}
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
            name={'confirmationCode'}
            label={t('lodging_confirmation_code', 'Confirmation Code')}
            description={t('lodging_confirmation_code_desc', 'Booking Id, Reservation code etc')}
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
            label={t('lodging_cost', 'Cost')}
            maxWidth={260}
            description={t('lodging_cost_desc', 'Charges for this accommodation')}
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
