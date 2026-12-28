import { Button, Grid, rem, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import dayjs from 'dayjs';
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
import { saveTransportation } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type {
  Attachment,
  Expense,
  Place,
  Transportation,
  TransportationFormSchema,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';

export const GenericTransportationModeForm = ({
  transportationType,
  trip,
  transportation,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  transportationType: string;
  trip: Trip;
  transportation?: Transportation;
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

  // Get expense from map if transportation has an expenseId
  const expense = transportation?.expenseId && expenseMap ? expenseMap.get(transportation.expenseId) : undefined;

  const form = useForm<TransportationFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      origin: transportation?.metadata?.origin || transportation?.origin,
      departureTime: transportation?.departureTime,
      destination: transportation?.metadata?.destination || transportation?.destination,
      arrivalTime: transportation?.arrivalTime,
      provider: transportation?.metadata?.provider,
      reservation: transportation?.metadata?.reservation,
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      originAddress: transportation?.metadata?.originAddress || '',
      destinationAddress: transportation?.metadata?.destinationAddress || '',
      originLocation: transportation?.metadata?.originLocation,
      destinationLocation: transportation?.metadata?.destinationLocation,
      link: transportation?.link,
      travellers: transportation?.travellers || [],
      bookedBy: transportation?.bookedBy,
      paidBy: expense?.paidBy,
      notes: transportation?.metadata?.notes || '',
    },
    validate: {},
  });

  // @ts-expect-error it ok
  const handleFormSubmit = async (values) => {
    setSaving(true);

    try {
      let existingExpenseId = transportation?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;
      const originName = values.origin.name || values.origin;
      const destinationName = values.destination.name || values.destination;

      const payload: SaveEntityPayload = {
        entityId: transportation?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Transportation: ${originName} -> ${destinationName}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.departureTime),
              category: 'transportation',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          type: transportationType,
          origin: originName,
          destination: destinationName,
          cost: { value: values.cost, currency: values.currencyCode },
          departureTime: fakeAsUtcString(values.departureTime),
          arrivalTime: fakeAsUtcString(values.arrivalTime),
          link: values.link,
          travellers: values.travellers || [],
          bookedBy: values.bookedBy || '',
          metadata: {
            provider: values.provider,
            reservation: values.reservation,
            origin: values.origin,
            destination: values.destination,
            originAddress: values.originAddress,
            destinationAddress: values.destinationAddress,
            originLocation: locationAt(values.originAddress, values.originLocation),
            destinationLocation: locationAt(values.destinationAddress, values.destinationLocation),
            notes: values.notes?.trim(),
          },
        },
      };

      await saveTransportation(trip.id, payload, files);
      onSuccess();
    } catch (error) {
      showSaveErrorNotification({ error, title: t('transportation_save_failed', 'Unable to save Transportation') });
    } finally {
      setSaving(false);
    }
  };

  // Where a train, bus or ferry leaves or arrives can be found by name. A car goes from any address.
  const addressField = (end: 'origin' | 'destination', description: string) => {
    const name = `${end}Address` as const;
    const props = { name, label: t('address', 'Address'), description, 'data-testid': name };
    if (transportationType === 'car') {
      return (
        <TextInput
          {...props}
          placeholder={t('station_address_placeholder', 'Station, stop or port')}
          required
          key={form.key(name)}
          {...form.getInputProps(name)}
        />
      );
    }
    return (
      <AddressField
        {...props}
        trip={trip}
        only="stations"
        destinationId={(form.getValues()[end] as unknown as Place | undefined)?.id}
        location={form.getValues()[`${end}Location`]}
        key={form.key(name)}
        {...form.getInputProps(name)}
        onPick={({ location, destination }) => {
          form.setFieldValue(`${end}Location`, location);
          if (!form.getValues()[end] && destination) {
            form.setFieldValue(end, destination as never);
          }
        }}
      />
    );
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as UseFormReturnType<unknown>}
            propName={'origin'}
            presetDestinations={trip.destinations || []}
            label={t('transportation_from', 'From')}
            description={t('origin_place', 'Origin Place')}
            key={form.key('origin')}
            {...form.getInputProps('origin')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {addressField('origin', t('origin_address', 'Address of the car port, bus station etc.'))}
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as UseFormReturnType<unknown>}
            propName={'destination'}
            presetDestinations={trip.destinations || []}
            label={t('transportation_to', 'To')}
            description={t('destination_place', 'Destination Place')}
            key={form.key('destination')}
            {...form.getInputProps('destination')}
          />
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          {addressField('destination', t('destination_address', 'Address of the car port, bus station etc.'))}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            dropdownType="modal"
            valueFormat={getFormatDateTimeString(user)}
            name={'departureTime'}
            description={t('departure_time_desc', 'Departure date and time')}
            miw={rem('200px')}
            label={t('transportation_departure_time', 'Departure')}
            clearable
            required
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={trip.endDate}
            key={form.key('departureTime')}
            {...form.getInputProps('departureTime')}
            data-testid={'departure-time'}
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
            name={'arrivalTime'}
            label={t('transportation_arrival_time', 'Arrival')}
            description={t('arrival_time_desc', 'Arrival date and time')}
            required
            miw={rem('200px')}
            defaultDate={trip.startDate}
            minDate={trip.startDate}
            maxDate={dayjs(trip.endDate).endOf('day').toDate()}
            clearable
            key={form.key('arrivalTime')}
            {...form.getInputProps('arrivalTime')}
            data-testid={'arrival-time'}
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
            name={'provider'}
            label={t('transportation_provider', 'Provider')}
            description={t('transportation_provider_desc', 'Service provider. Bus/Ferry Company etc')}
            placeholder={t('provider_placeholder', 'Rail, bus or ferry company')}
            required
            key={form.key('provider')}
            {...form.getInputProps('provider')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'reservation'}
            label={t('transportation_reservation', 'Reservation')}
            key={form.key('reservation')}
            description={t('reservation_desc', 'Ticket Id, Confirmation code etc')}
            placeholder={t('reservation_placeholder', 'Ticket or booking code')}
            {...form.getInputProps('reservation')}
          />
          <PersonSelect
            label={t('booked_by', 'Booked by')}
            tripTravellers={tripTravellers}
            key={form.key('bookedBy')}
            {...form.getInputProps('bookedBy')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {' '}
          <TextInput
            name={'link'}
            label={t('link', 'Link')}
            key={form.key('link')}
            description={t('link_desc', 'Related link')}
            {...form.getInputProps('link')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {' '}
          <CurrencyInput
            costKey={form.key('cost')}
            costProps={form.getInputProps('cost')}
            currencyCodeKey={form.key('currencyCode')}
            currencyCodeProps={form.getInputProps('currencyCode')}
            label={t('transportation_cost', 'Cost')}
            description={t('transportation_cost_desc', 'Charges for this transportation')}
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
