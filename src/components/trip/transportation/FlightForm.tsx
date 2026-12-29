import { Button, Grid, Stack, Textarea, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconChairDirector, IconCodeCircle, IconLink, IconPlane } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { airTrailProblem } from '@src/components/airtrail/airTrailProblem.ts';
import { AirTrailSuggestions } from '@src/components/airtrail/AirTrailSuggestions.tsx';
import { airTrailLinksKey } from '@src/components/airtrail/useAirTrail.ts';
import { useNeedsServer } from '@src/components/offline/useNeedsServer.ts';
import { AttachmentsUploadField } from '@src/components/trip/attachments/AttachmentsUploadField.tsx';
import { PersonSelect } from '@src/components/trip/PersonSelect.tsx';
import { AirlineSelect } from '@src/components/trip/transportation/AirlineSelect.tsx';
import { AirportSelect } from '@src/components/trip/transportation/AirportSelect.tsx';
import { TravellerMultiSelect } from '@src/components/trip/TravellerMultiSelect.tsx';
import { CurrencyInput } from '@src/components/util/CurrencyInput.tsx';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { getFlightRoute, linkAirTrailFlight, saveTransportation } from '@src/lib/api';
import { dayString } from '@src/lib/localTime.ts';
import { showErrorNotification, showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { fakeAsUtcString, getFormatDateTimeString, getTimePickerFormat } from '@src/lib/time.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { SaveEntityPayload } from '@src/lib/api';
import type { AirTrailSuggestion } from '@src/types/airtrail.ts';
import type {
  Airline,
  Airport,
  Attachment,
  Expense,
  FlightFormSchema,
  Transportation,
  TravellerProfile,
  Trip,
} from '@src/types/trips.ts';

export const FlightForm = ({
  trip,
  transportation,
  onSuccess,
  onCancel,
  exitingAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  transportation?: Transportation;
  onSuccess: () => void;
  onCancel: () => void;
  exitingAttachments?: Attachment[];
  expenseMap?: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const { offline } = useNeedsServer();
  const [files, setFiles] = useState<File[]>([]);
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState<boolean>(false);

  const [origin, setOrigin] = useState<Airport>(transportation?.metadata?.origin || transportation?.origin);
  const [destination, setDestination] = useState<Airport>(
    transportation?.metadata?.destination || transportation?.destination
  );
  const [airline, setAirline] = useState<Airline>(transportation?.metadata?.provider);
  // The AirTrail flight it was filled in from, linked once it is saved if it is still that flight
  const [picked, setPicked] = useState<AirTrailSuggestion>();
  const queryClient = useQueryClient();

  const _loadFlightInfo = (f: UseFormReturnType<unknown>, flightNumber: string) => {
    if (!flightNumber || flightNumber === '' || flightNumber === transportation?.metadata?.flightNumber) {
      return;
    }

    getFlightRoute(flightNumber).then((route) => {
      const origin = route?.origin;
      const destination = route?.destination;
      const airline = route?.airline;

      if (origin) {
        f.setFieldValue('origin', origin);
        setOrigin(origin);
      }

      if (destination) {
        f.setFieldValue('destination', destination);
        setDestination(destination);
      }

      if (airline) {
        f.setFieldValue('provider', airline);
        setAirline(airline);
      }
    });
  };

  const getFlightInfo = useDebouncedCallback((f: UseFormReturnType<unknown>, flightNumber: string) => {
    _loadFlightInfo(f, flightNumber);
  }, 500);

  const expense = transportation?.expenseId && expenseMap ? expenseMap.get(transportation.expenseId) : undefined;
  const form = useForm<FlightFormSchema>({
    mode: 'uncontrolled',
    initialValues: {
      origin: transportation?.metadata?.origin || transportation?.origin,
      departureTime: transportation?.departureTime,
      destination: transportation?.metadata?.destination || transportation?.destination,
      arrivalTime: transportation?.arrivalTime,
      link: transportation?.link,
      provider: transportation?.metadata?.provider,
      reservation: transportation?.metadata?.reservation,
      cost: expense?.cost?.value,
      currencyCode: expense?.cost?.currency || user?.currencyCode || 'USD',
      flightNumber: transportation?.metadata?.flightNumber || '',
      notes: transportation?.metadata?.notes || '',
      seats: transportation?.metadata?.seats || '',
      travellers: transportation?.travellers || [],
      bookedBy: transportation?.bookedBy,
      paidBy: expense?.paidBy,
    },
    validate: {},
  });

  // A flight from the user's AirTrail fills in what it knows, and is linked to it
  const fillFromAirTrail = (flight: AirTrailSuggestion) => {
    const airport = (found: Airport | undefined, code: string | undefined) =>
      found || (code ? ({ iataCode: code, name: code } as Airport) : undefined);
    const from = airport(flight.origin, flight.originCode);
    const to = airport(flight.destination, flight.destinationCode);
    const by = flight.provider || (flight.airlineName ? ({ name: flight.airlineName } as Airline) : undefined);
    if (flight.flightNumber) form.setFieldValue('flightNumber', flight.flightNumber);
    if (from) {
      form.setFieldValue('origin', from);
      setOrigin(from);
    }
    if (to) {
      form.setFieldValue('destination', to);
      setDestination(to);
    }
    if (by) {
      // Like the route lookup above, the form keeps the airline itself
      (form as unknown as UseFormReturnType<unknown>).setFieldValue('provider', by);
      setAirline(by);
    }
    if (flight.departureTime) form.setFieldValue('departureTime', flight.departureTime);
    if (flight.arrivalTime) form.setFieldValue('arrivalTime', flight.arrivalTime);
    if (flight.seat && !form.getValues().seats) form.setFieldValue('seats', flight.seat);
    setPicked(flight);
  };

  // @ts-expect-error it ok
  const handleFormSubmit = async (values) => {
    setSaving(true);

    try {
      let existingExpenseId = transportation?.expenseId;
      if (existingExpenseId && expenseMap && !expenseMap.has(existingExpenseId)) {
        existingExpenseId = undefined;
      }

      const hasCost = values.cost && values.cost > 0;

      const payload: SaveEntityPayload = {
        entityId: transportation?.id,
        existingExpenseId: existingExpenseId || '',
        existingAttachmentIds: (exitingAttachments || []).map((a: Attachment) => a.id),
        expense: hasCost
          ? {
              name: `Flight: ${values.origin.iataCode || values.origin} to ${values.destination.iataCode || values.destination}`,
              cost: { value: values.cost as number, currency: values.currencyCode as string },
              occurredOn: fakeAsUtcString(values.departureTime),
              category: 'transportation',
              paidBy: values.paidBy || '',
            }
          : undefined,
        entityData: {
          type: 'flight',
          origin: values.origin.iataCode || values.origin,
          destination: values.destination.iataCode || values.destination,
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
            flightNumber: values.flightNumber,
            seats: values.seats,
            notes: values.notes?.trim(),
          },
        },
      };

      const saved = (await saveTransportation(trip.id, payload, files)) as { id?: string } | undefined;
      const savedId = saved?.id || transportation?.id;
      const day = (value?: string | Date) => (value ? dayjs(value).format('YYYY-MM-DD') : undefined);
      const number = (value?: string) => (value || '').replace(/\s/g, '').toUpperCase();
      const stillPicked =
        picked &&
        number(values.flightNumber) === number(picked.flightNumber) &&
        (!picked.departureTime || day(values.departureTime) === day(picked.departureTime));
      if (picked && stillPicked && savedId) {
        // The flight is saved either way; the person hears when it could not be linked
        const state = await linkAirTrailFlight(trip.id, savedId, picked.airtrailId)
          .then((answer) => answer.state)
          .catch(() => 'unreachable' as const);
        if (state !== 'ok') {
          showErrorNotification({
            error: state,
            title: t('airtrail_title', 'AirTrail'),
            message: `${t('airtrail_link_failed', 'The flight is saved, but not linked to AirTrail. Fill it in from there again to link it.')} ${airTrailProblem(state, t)}`,
          });
        }
        await queryClient.invalidateQueries({ queryKey: airTrailLinksKey(trip.id) });
        await queryClient.invalidateQueries({ queryKey: ['airtrailFlights', trip.id] });
      }
      onSuccess();
    } catch (error) {
      showSaveErrorNotification({ error, title: t('flight_creation_failed', 'Unable to save flight') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={form.onSubmit((values) => handleFormSubmit(values))}>
      <Stack>
        <AirTrailSuggestions
          tripId={trip.id}
          transportationId={transportation?.id}
          day={
            transportation?.departureTime?.slice(0, 10) ||
            (trip.startDay ? dayString(trip.startDay) : dayjs(trip.startDate).format('YYYY-MM-DD'))
          }
          onPick={fillFromAirTrail}
        />
        <Grid>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              name={'flightNumber'}
              label={t('transportation_flight_number', 'Flight Number')}
              key={form.key('flightNumber')}
              rightSection={<IconPlane size={15} />}
              description={
                offline
                  ? t('flight_lookup_offline', 'Looking up the flight needs a connection to your server')
                  : t('flight_number_desc', 'ICAO Flight Designation')
              }
              placeholder={t('flight_number_placeholder', 'e.g. TP209')}
              descriptionProps={offline ? { className: 'surmai-keep-description' } : undefined}
              {...form.getInputProps('flightNumber')}
              onBlur={(ev) => {
                if (!offline) getFlightInfo(form, ev.target.value);
              }}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              name={'reservation'}
              label={t('transportation_confirmation_code', 'Confirmation Code')}
              key={form.key('reservation')}
              description={t('reservation_desc', 'Ticket Id, Confirmation code etc')}
              placeholder={t('reservation_placeholder', 'Ticket or booking code')}
              {...form.getInputProps('reservation')}
              rightSection={<IconCodeCircle size={15} />}
            />
            <PersonSelect
              label={t('booked_by', 'Booked by')}
              tripTravellers={tripTravellers}
              key={form.key('bookedBy')}
              {...form.getInputProps('bookedBy')}
            />
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6 }}>
            <AirportSelect
              form={form as unknown as UseFormReturnType<unknown>}
              propName={'origin'}
              label={t('transportation_from', 'From')}
              description={t('airport_from_desc', 'Departure Airport')}
              currentValue={origin}
            />
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6 }}>
            <DateTimePicker
              dropdownType="modal"
              valueFormat={getFormatDateTimeString(user)}
              name={'departureTime'}
              description={t('departure_time_desc', 'Departure date and time')}
              label={t('transportation_departure_time', 'Departure')}
              clearable
              required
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
            <AirportSelect
              form={form as unknown as UseFormReturnType<unknown>}
              propName={'destination'}
              label={t('transportation_to', 'To')}
              description={t('airport_to_desc', 'Arrival Airport')}
              currentValue={destination}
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
            <AirlineSelect
              form={form as unknown as UseFormReturnType<unknown>}
              propName={'provider'}
              label={t('transportation_airline', 'Airline')}
              description={t('airline_desc', 'Select an Airline')}
              required={true}
              withAsterisk={true}
              currentValue={airline}
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              name={'seats'}
              label={t('seats', 'Seats')}
              key={form.key('seats')}
              description={t('seats_desc', 'Reserved seats, if any')}
              placeholder={t('seats_placeholder', 'e.g. 23A, 23B')}
              rightSection={<IconChairDirector size={15} />}
              {...form.getInputProps('seats')}
            />
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              name={'link'}
              label={t('link', 'Link')}
              key={form.key('link')}
              description={t('link_desc', 'Related link')}
              rightSection={<IconLink size={15} />}
              {...form.getInputProps('link')}
            />
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6 }}>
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
      </Stack>
    </form>
  );
};
