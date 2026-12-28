import { Button, Grid, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { AddressField } from '@src/components/places/AddressField.tsx';
import { locationAt } from '@src/components/places/placeAddress.ts';
import { PlaceSelect } from '@src/components/places/PlaceSelect.tsx';
import { AttachmentsUploadField } from '@src/components/trip/attachments/AttachmentsUploadField.tsx';
import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';
import { TravellerMultiSelect } from '@src/components/trip/TravellerMultiSelect.tsx';
import { CurrencyInput } from '@src/components/util/CurrencyInput.tsx';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { saveActivity } from '@src/lib/api';
import i18n from '@src/lib/i18n.ts';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type { Activity, ActivityFormSchema, Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericActivityForm = ({
  trip,
  activity,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  activity?: Activity;
  /** Gets the activity as it was saved */
  onSuccess: (saved?: Activity) => void;
  onCancel: () => void;
  exitingAttachments?: Attachment[];
  expenseMap?: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState<boolean>(false);

  // Get expense from map if activity has an expenseId
  const expense = activity?.expenseId && expenseMap ? expenseMap.get(activity.expenseId) : undefined;

  const form = useForm<ActivityFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      name: activity?.name,
      description: activity?.description,
      address: activity?.address,
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      startDate: activity?.startDate,
      endDate: activity?.endDate,
      link: activity?.link,
      place: activity?.metadata?.place,
      location: activity?.metadata?.location,
      travellers: activity?.travellers || [],
      bookedBy: activity?.bookedBy,
      paidBy: expense?.paidBy,
    },
  });

  const handleFormSubmit = async (values: ActivityFormSchema) => {
    setSaving(true);

    try {
      let existingExpenseId = activity?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;

      const payload: SaveEntityPayload = {
        entityId: activity?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Activity: ${values.name}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.startDate),
              category: 'activities',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          name: values.name,
          description: values.description,
          address: values.address,
          startDate: fakeAsUtcString(values.startDate),
          endDate: fakeAsUtcString(values.endDate),
          link: values.link,
          travellers: values.travellers || [],
          bookedBy: values.bookedBy || '',
          cost: { value: values.cost, currency: values.currencyCode },
          metadata: { place: values.place, location: locationAt(values.address, values.location) },
        },
      };

      onSuccess((await saveActivity(trip.id, payload, files)) as Activity | undefined);
    } catch (error) {
      showSaveErrorNotification({ error, title: t('activity_save_failed', 'Unable to save Activity') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Grid>
        <Grid.Col span={12}>
          <TextInput
            name={'name'}
            label={t('activity_name', 'Name')}
            description={t('activity_name_desc', 'Name of the activity e.g. Hike to Diamond Head')}
            placeholder={t('activity_name_placeholder', 'e.g. Hike to Diamond Head')}
            required
            key={form.key('name')}
            {...form.getInputProps('name')}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <Textarea
            name={'address'}
            label={t('activity_description', 'Description')}
            description={t('activity_desc_desc', 'More description if required')}
            key={form.key('description')}
            {...form.getInputProps('description')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as UseFormReturnType<unknown>}
            propName={'place'}
            presetDestinations={trip.destinations || []}
            label={i18n.t('activity_place', 'Destination')}
            description={i18n.t('activity_place_desc', 'Associated destination')}
            key={form.key('place')}
            {...form.getInputProps('place')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <AddressField
            trip={trip}
            destinationId={form.getValues().place?.id}
            location={form.getValues().location}
            label={t('activity_address', 'Address')}
            description={t('activity_address_desc', 'Location of the activity')}
            required={false}
            {...form.getInputProps('address')}
            onPick={({ location, destination }) => {
              form.setFieldValue('location', location);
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
            label={t('activity_start_date', 'Start Date')}
            description={t('activity_start_date_desc', 'Activity start date and time')}
            clearable
            required
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={trip.endDate}
            key={form.key('startDate')}
            {...form.getInputProps('startDate')}
            data-testid={'activity-start-date'}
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
            label={t('activity_end_date', 'End Date')}
            description={t('activity_end_date_desc', 'Activity end date and time')}
            clearable
            required
            minDate={trip.startDate}
            maxDate={trip.endDate}
            key={form.key('endDate')}
            {...form.getInputProps('endDate')}
            data-testid={'activity-end-date'}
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
            name={'link'}
            label={t('link', 'Link')}
            key={form.key('link')}
            description={t('link_desc', 'Related link')}
            {...form.getInputProps('link')}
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
            label={t('activity_cost', 'Cost')}
            description={t('activity_cost_desc', 'Charges for this activity')}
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

        <Grid.Col span={12}>
          <TravellerMultiSelect
            tripTravellers={tripTravellers}
            value={form.getValues().travellers}
            onChange={(value) => form.setFieldValue('travellers', value)}
            formKey={form.key('travellers')}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <AttachmentsUploadField files={files} setFiles={setFiles} />
        </Grid.Col>
      </Grid>

      <FormActions>
        <Button type={'submit'} loading={saving} w={'min-content'}>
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
