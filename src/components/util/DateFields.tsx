import { DatePickerInput as MantineDatePickerInput, DateTimePicker as MantineDateTimePicker } from '@mantine/dates';
import dayjs from 'dayjs';
import { useState } from 'react';

import type { DatePickerInputProps, DatePickerType, DateTimePickerProps } from '@mantine/dates';
import type { ReactNode } from 'react';

type Chosen = string | Date | null | undefined | (string | Date | null)[];

/**
 * These fields are buttons, and a button's label hides what is in it from a
 * screen reader: it says "Start Date" and never which date. So the name gets
 * the date as well.
 */
const nameWithDate = (label: ReactNode, chosen: Chosen, format: string) => {
  if (typeof label !== 'string') return undefined;
  const dates = (Array.isArray(chosen) ? chosen : [chosen]).filter((date): date is string | Date => !!date);
  return dates.length ? `${label}: ${dates.map((date) => dayjs(date).format(format)).join(' – ')}` : label;
};

/** Mantine's DateTimePicker, which also reads out the date that is chosen. */
export const DateTimePicker = (props: DateTimePickerProps) => {
  const { label, value, defaultValue, onChange, valueFormat = 'DD/MM/YYYY HH:mm' } = props;
  const [picked, setPicked] = useState<Chosen>(defaultValue);
  return (
    <MantineDateTimePicker
      aria-label={nameWithDate(label, value === undefined ? picked : value, String(valueFormat))}
      {...props}
      onChange={(...args) => {
        setPicked(args[0]);
        onChange?.(...args);
      }}
    />
  );
};

/** Mantine's DatePickerInput, which also reads out the dates that are chosen. */
export const DatePickerInput = <Type extends DatePickerType = 'default'>(props: DatePickerInputProps<Type>) => {
  const { label, value, defaultValue, onChange, valueFormat = 'MMMM D, YYYY' } = props;
  const [picked, setPicked] = useState<Chosen>(defaultValue as Chosen);
  return (
    <MantineDatePickerInput<Type>
      aria-label={nameWithDate(label, value === undefined ? picked : (value as Chosen), String(valueFormat))}
      {...props}
      onChange={(dates) => {
        setPicked(dates as Chosen);
        onChange?.(dates);
      }}
    />
  );
};
