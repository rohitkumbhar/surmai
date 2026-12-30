import { Button, Checkbox, Fieldset, Grid, Group, Stack, Text } from '@mantine/core';
import { IconMoon, IconPlus, IconTrash } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PlaceSelect } from '@src/components/places/PlaceSelect.tsx';
import { PortMapNote } from '@src/components/trip/transportation/PortMapNote.tsx';
import classes from '@src/components/trip/transportation/Transportation.module.css';
import { DateTimePicker } from '@src/components/util/DateFields.tsx';
import { MAX_PORT_CALLS, newPortCall } from '@src/lib/cruise.ts';

import type { DateTimePickerProps } from '@mantine/dates';
import type { UseFormReturnType } from '@mantine/form';
import type { CruiseFormSchema, Trip } from '@src/types/trips.ts';

/**
 * One port of call. It keeps its arrival and all-aboard times as they are picked, so that the all-aboard picker
 * opens on the day of the arrival and the note on a night in port shows at once.
 */
const PortCallRow = ({
  form,
  trip,
  pickerProps,
  index,
}: {
  form: UseFormReturnType<CruiseFormSchema>;
  trip: Trip;
  pickerProps: DateTimePickerProps;
  index: number;
}) => {
  const { t } = useTranslation();
  const call = form.getValues().portCalls[index];
  const field = (name: string) => `portCalls.${index}.${name}`;
  const [arrival, setArrival] = useState(call.arrival);
  const [allAboard, setAllAboard] = useState(call.allAboard);
  const arrivalProps = form.getInputProps(field('arrival'));
  const allAboardProps = form.getInputProps(field('allAboard'));
  const arrivalDay = arrival ? dayjs(arrival).format('YYYY-MM-DD') : undefined;
  const overnight = !!arrival && !!allAboard && dayjs(allAboard).isAfter(arrival, 'day');

  return (
    <Grid data-testid="port-call" role="group" aria-label={`${t('cruise_port', 'Port')} ${index + 1}`}>
      <Grid.Col span={12}>
        <PlaceSelect
          form={form as unknown as UseFormReturnType<unknown>}
          propName={field('place')}
          presetDestinations={trip.destinations || []}
          label={t('cruise_port', 'Port')}
          description={t('cruise_port_desc', 'Where the ship stops')}
          requirePick
          below={(place) => <PortMapNote place={place} />}
          key={form.key(field('place'))}
          {...form.getInputProps(field('place'))}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 6 }}>
        <DateTimePicker
          {...pickerProps}
          label={t('cruise_port_arrival', 'Arrival')}
          required
          key={form.key(field('arrival'))}
          {...arrivalProps}
          onChange={(value) => {
            setArrival(value);
            arrivalProps.onChange(value);
          }}
          data-testid="port-arrival"
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 6 }}>
        <DateTimePicker
          {...pickerProps}
          // All aboard is on the day of the arrival or later, so the picker opens there
          {...(arrivalDay ? { defaultDate: arrivalDay, minDate: arrivalDay } : {})}
          label={t('cruise_all_aboard', 'All aboard')}
          key={form.key(field('allAboard'))}
          {...allAboardProps}
          onChange={(value) => {
            setAllAboard(value);
            allAboardProps.onChange(value);
          }}
          data-testid="port-all-aboard"
        />
        {overnight && (
          <Group gap={4} mt={4} wrap="nowrap" c="dimmed" data-testid="port-overnight">
            <IconMoon size={14} aria-hidden />
            <Text size="xs">{t('cruise_overnight', 'Overnight stay')}</Text>
          </Group>
        )}
      </Grid.Col>
      <Grid.Col span={12}>
        <Group justify="space-between">
          <Checkbox
            label={t('cruise_tender', 'Tender port (small boats to the shore)')}
            key={form.key(field('tender'))}
            {...form.getInputProps(field('tender'), { type: 'checkbox' })}
          />
          <Button
            variant="subtle"
            color="red"
            className={classes.removePort}
            size="compact-sm"
            leftSection={<IconTrash size={14} />}
            onClick={() => form.removeListItem('portCalls', index)}
          >
            {t('cruise_remove_port', 'Remove port')}
          </Button>
        </Group>
      </Grid.Col>
    </Grid>
  );
};

/** The ports a cruise calls at. They are put in order of arrival when the cruise is saved. */
export const PortCallsField = ({
  form,
  trip,
  pickerProps,
}: {
  form: UseFormReturnType<CruiseFormSchema>;
  trip: Trip;
  pickerProps: DateTimePickerProps;
}) => {
  const { t } = useTranslation();
  const calls = form.getValues().portCalls;

  return (
    <Fieldset legend={t('cruise_ports', 'Ports of call')}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t('cruise_ports_desc', 'Use ship time, as in the daily program. Ports are put in order of arrival.')}
        </Text>
        {calls.map((call, index) => (
          <PortCallRow key={call.key} form={form} trip={trip} pickerProps={pickerProps} index={index} />
        ))}
        <Button
          variant="default"
          w="fit-content"
          leftSection={<IconPlus size={14} />}
          disabled={calls.length >= MAX_PORT_CALLS}
          onClick={() => form.insertListItem('portCalls', newPortCall())}
        >
          {t('cruise_add_port', 'Add port')}
        </Button>
      </Stack>
    </Fieldset>
  );
};
