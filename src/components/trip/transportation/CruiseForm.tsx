import { Button, Checkbox, Grid, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { PlaceSelect } from '@src/components/places/PlaceSelect.tsx';
import { AttachmentsUploadField } from '@src/components/trip/attachments/AttachmentsUploadField.tsx';
import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';
import { PortCallsField } from '@src/components/trip/transportation/PortCallsField.tsx';
import { PortMapNote } from '@src/components/trip/transportation/PortMapNote.tsx';
import { TravellerMultiSelect } from '@src/components/trip/TravellerMultiSelect.tsx';
import { CurrencyInput } from '@src/components/util/CurrencyInput.tsx';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { saveTransportation, updateTrip } from '@src/lib/api';
import { cruiseOf, newPortCall, placeToKeep, portCallsToSave } from '@src/lib/cruise.ts';
import { cruisePorts, withCruisePorts } from '@src/lib/cruiseDestinations.ts';
import { fromStored, toStored } from '@src/lib/localTime.ts';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type {
  Attachment,
  CruiseFormSchema,
  Expense,
  Place,
  Transportation,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';

const nameOf = (place?: Place | string) => (typeof place === 'string' ? place : place?.name) || '';

/** Adds or edits a cruise. */
export const CruiseForm = ({
  trip,
  cruise,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  cruise?: Transportation;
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
  const { offline } = useSurmaiContext();
  const queryClient = useQueryClient();
  // On for a new cruise; when one is edited, the destinations may have been arranged since
  const [addDestinations, setAddDestinations] = useState<boolean>(!cruise?.id);

  const expense = cruise?.expenseId && expenseMap ? expenseMap.get(cruise.expenseId) : undefined;
  const details = cruiseOf(cruise);
  /** The field shows what was typed, also when nothing was picked from its list */
  const portRule = (value: Place | string | undefined) =>
    nameOf(value) ? null : t('cruise_pick_place', 'Pick a place from the list');
  const form = useForm<CruiseFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      provider: cruise?.metadata?.provider || '',
      ship: details?.ship || '',
      cabin: details?.cabin || '',
      origin: cruise?.metadata?.origin || cruise?.origin,
      departureTime: cruise?.departureTime,
      destination: cruise?.metadata?.destination || cruise?.destination,
      arrivalTime: cruise?.arrivalTime,
      portCalls: (details?.portCalls || []).map((call) =>
        newPortCall({
          place: call.place,
          arrival: fromStored(call.arrival),
          allAboard: fromStored(call.allAboard),
          tender: !!call.tender,
        })
      ),
      reservation: cruise?.metadata?.reservation || '',
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      link: cruise?.link || '',
      travellers: cruise?.travellers || [],
      bookedBy: cruise?.bookedBy,
      paidBy: expense?.paidBy,
      notes: cruise?.metadata?.notes || '',
    },
    validate: {
      origin: portRule,
      destination: portRule,
      // Without them, the cruise has no days to be shown on
      departureTime: (value) => (value ? null : t('cruise_departure_required', 'Enter when the cruise departs')),
      // The departure, the return and the ports are each in the time of their own place, so only their days are
      // compared: a time is not known to be earlier without the time zones
      arrivalTime: (value, values) => {
        if (!value) {
          return t('cruise_return_required', 'Enter when the cruise returns');
        }
        return values.departureTime && dayjs(value).isBefore(values.departureTime, 'day')
          ? t('cruise_return_too_early', 'The return is before the departure')
          : null;
      },
      portCalls: {
        place: portRule,
        arrival: (value, values) => {
          if (!value) {
            // Without it, the port has no day to be shown on
            return t('cruise_port_arrival_required', 'Enter when the ship arrives');
          }
          return (values.departureTime && dayjs(value).isBefore(values.departureTime, 'day')) ||
            (values.arrivalTime && dayjs(value).isAfter(values.arrivalTime, 'day'))
            ? t('cruise_port_outside', 'This is not during the cruise')
            : null;
        },
        allAboard: (value, values, path) => {
          const arrival = values.portCalls[Number(path.split('.')[1])]?.arrival;
          return value && arrival && !dayjs(value).isAfter(arrival)
            ? t('cruise_all_aboard_too_early', 'This is before the arrival')
            : null;
        },
      },
    },
  });

  /** Most cruises end where they start, so an empty disembarkation port, never typed in, takes the embarkation port */
  const fillDisembarkation = (place: Place) => {
    if (!form.getValues().destination && !form.isTouched('destination')) {
      form.setFieldValue('destination', place);
    }
  };

  const handleFormSubmit = async (values: CruiseFormSchema) => {
    setSaving(true);

    try {
      let existingExpenseId = cruise?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;

      const payload: SaveEntityPayload = {
        entityId: cruise?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Cruise: ${values.ship}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.departureTime),
              category: 'transportation',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          type: 'cruise',
          origin: nameOf(values.origin),
          destination: nameOf(values.destination),
          cost: { value: values.cost, currency: values.currencyCode },
          departureTime: fakeAsUtcString(values.departureTime),
          arrivalTime: fakeAsUtcString(values.arrivalTime),
          link: values.link,
          travellers: values.travellers || [],
          bookedBy: values.bookedBy || '',
          metadata: {
            // What the form does not show stays
            ...cruise?.metadata,
            provider: values.provider,
            reservation: values.reservation,
            origin: placeToKeep(values.origin),
            destination: placeToKeep(values.destination),
            notes: values.notes?.trim(),
            ship: values.ship.trim(),
            cabin: values.cabin.trim(),
            portCalls: portCallsToSave(values.portCalls),
          },
        },
      };

      await saveTransportation(trip.id, payload, files);
      if (addDestinations && !offline) {
        // From the form, so a destination keeps the time zone its port is saved without, sorted as the cruise saves them
        const calls = [...values.portCalls]
          .sort((a, b) => toStored(a.arrival).localeCompare(toStored(b.arrival)))
          .map((call) => call.place);
        const ports = cruisePorts([values.origin, ...calls, values.destination]);
        const { destinations, changed } = withCruisePorts(trip.destinations, ports);
        // The cruise is saved by now. Keeping the form open would save it a second time.
        if (changed) {
          await updateTrip(trip.id, { destinations } as Trip)
            .then(() => refreshTrips(queryClient, [trip.id]))
            .catch((error) =>
              showSaveErrorNotification({
                error,
                title: t('cruise_destinations_failed', 'The cruise is saved, but its ports are not in the destinations'),
              })
            );
        }
      }
      onSuccess();
    } catch (error) {
      showSaveErrorNotification({ error, title: t('cruise_save_failed', 'Unable to save cruise') });
    } finally {
      setSaving(false);
    }
  };

  const pickerProps = {
    dropdownType: 'modal' as const,
    valueFormat: getFormatDateTimeString(user),
    clearable: true,
    defaultDate: trip.startDate,
    minDate: trip.startDate,
    maxDate: dayjs(trip.endDate).endOf('day').toDate(),
    submitButtonProps: { 'aria-label': t('submit_date', 'Submit Date') },
    timePickerProps: { format: getTimePickerFormat(user) } as const,
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'provider'}
            label={t('cruise_line', 'Cruise line')}
            description={t('cruise_line_desc', 'Company that runs the cruise')}
            required
            key={form.key('provider')}
            {...form.getInputProps('provider')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'ship'}
            label={t('cruise_ship', 'Ship')}
            description={t('cruise_ship_desc', 'Name of the ship')}
            required
            key={form.key('ship')}
            {...form.getInputProps('ship')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as unknown as UseFormReturnType<unknown>}
            propName={'origin'}
            presetDestinations={trip.destinations || []}
            label={t('cruise_embarkation_port', 'Embarkation port')}
            description={t('cruise_embarkation_port_desc', 'Where the cruise starts')}
            requirePick
            below={(place) => <PortMapNote place={place} />}
            onPick={fillDisembarkation}
            key={form.key('origin')}
            {...form.getInputProps('origin')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            {...pickerProps}
            name={'departureTime'}
            label={t('cruise_departure', 'Departure')}
            description={t('cruise_departure_desc', 'When the ship sails')}
            required
            key={form.key('departureTime')}
            {...form.getInputProps('departureTime')}
            data-testid={'cruise-departure'}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <PlaceSelect
            form={form as unknown as UseFormReturnType<unknown>}
            propName={'destination'}
            presetDestinations={trip.destinations || []}
            label={t('cruise_disembarkation_port', 'Disembarkation port')}
            description={t('cruise_disembarkation_port_desc', 'Where the cruise ends')}
            requirePick
            below={(place) => <PortMapNote place={place} />}
            key={form.key('destination')}
            {...form.getInputProps('destination')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <DateTimePicker
            {...pickerProps}
            name={'arrivalTime'}
            label={t('cruise_return', 'Return')}
            description={t('cruise_return_desc', 'When the ship is back in port')}
            required
            key={form.key('arrivalTime')}
            {...form.getInputProps('arrivalTime')}
            data-testid={'cruise-return'}
          />
        </Grid.Col>
        <Grid.Col span={12}>
          <PortCallsField form={form} trip={trip} pickerProps={pickerProps} />
          {!offline && (
            <Checkbox
              mt="sm"
              label={t('cruise_add_destinations', "Add the ports to the trip's destinations")}
              checked={addDestinations}
              onChange={(event) => setAddDestinations(event.currentTarget.checked)}
            />
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'cabin'}
            label={t('cruise_cabin', 'Cabin')}
            description={t('cruise_cabin_desc', 'Cabin or stateroom, such as 8234, deck 8')}
            key={form.key('cabin')}
            {...form.getInputProps('cabin')}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TextInput
            name={'reservation'}
            label={t('transportation_reservation', 'Reservation')}
            description={t('reservation_desc', 'Ticket Id, Confirmation code etc')}
            key={form.key('reservation')}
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
            description={t('cruise_cost_desc', 'Charges for this cruise')}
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
