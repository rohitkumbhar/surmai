import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DatePickerInput, DateTimePicker } from '@src/components/util/DateFields';

import type { ReactNode } from 'react';

const show = (field: ReactNode) => render(<MantineProvider>{field}</MantineProvider>);

describe('date fields', () => {
  it('name the chosen date and time, not just the field', () => {
    show(<DateTimePicker label="Start Date" valueFormat="MMM D, YYYY h:mm A" defaultValue="2026-12-29 08:00:00" />);
    expect(screen.getByRole('button', { name: 'Start Date: Dec 29, 2026 8:00 AM' })).toBeDefined();
  });

  it('follow a value that is set from outside', () => {
    show(<DateTimePicker label="Start Date" valueFormat="MMM D" value="2026-06-01 10:00:00" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Start Date: Jun 1' })).toBeDefined();
  });

  it('name both ends of a range', () => {
    show(
      <DatePickerInput
        type="range"
        label="Trip Dates"
        valueFormat="MMM D"
        defaultValue={['2026-06-01', '2026-06-08']}
      />
    );
    expect(screen.getByRole('button', { name: 'Trip Dates: Jun 1 – Jun 8' })).toBeDefined();
  });

  it('keep to the label while nothing is chosen', () => {
    show(<DatePickerInput type="range" label="Trip Dates" defaultValue={[null, null]} />);
    expect(screen.getByRole('button', { name: 'Trip Dates' })).toBeDefined();
  });
});
