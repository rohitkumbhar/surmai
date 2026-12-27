import { MantineProvider } from '@mantine/core';
import { DateInput, DatesProvider } from '@mantine/dates';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildTheme } from '@src/app/theme.ts';
import { monthDayFormat, monthYearFormat, parseTypedDate, setDateLanguage } from '@src/lib/dateLanguage.ts';
import i18n, { configureI18next } from '@src/lib/i18n.ts';
import { formatSpan } from '@src/lib/time.ts';

const day = '2026-12-29';

afterEach(() => setDateLanguage('en-US'));

describe('the language of dates', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => new Response('{}'))
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'i18next=; max-age=0';
  });

  it('is the one the app starts in, and follows it from there, back to English too', async () => {
    document.cookie = 'i18next=de-DE';
    await configureI18next();
    expect(i18n.language).toBe('de-DE');
    expect(dayjs(day).format('ddd, ll')).toBe('Di., 29. Dez. 2026');

    await i18n.changeLanguage('ja-JP');
    expect(dayjs(day).format('ll')).toBe('2026年12月29日');

    await i18n.changeLanguage('en-US');
    expect(dayjs(day).format('ddd, ll')).toBe('Tue, Dec 29, 2026');
  });
});

describe('dates without a day or a year', () => {
  it.each([
    ['en-US', 'Dec 29', 'Dec 2026'],
    ['de-DE', '29. Dez.', 'Dez. 2026'],
    ['ja-JP', '12月29日', '2026年12月'],
    ['cs-CZ', '29. pro', 'pro 2026'],
    ['fr-FR', '29 déc.', 'déc. 2026'],
    ['es-MX', '29 de dic', 'dic de 2026'],
  ])('are in the order of %s', (language, monthDay, monthYear) => {
    setDateLanguage(language);
    expect(dayjs(day).format(monthDayFormat())).toBe(monthDay);
    expect(dayjs(day).format(monthYearFormat())).toBe(monthYear);
  });

  it('are used for the first day of a span within a year', () => {
    setDateLanguage('de-DE');
    expect(formatSpan('2026-12-29T08:00:00', '2026-12-30T09:00:00').when).toBe('Di., 29. Dez. → Mi., 30. Dez. 2026');
  });
});

describe('parseTypedDate', () => {
  it.each(['en-US', 'de-DE', 'ja-JP', 'cs-CZ', 'fr-FR', 'es-MX'])('reads back what %s writes, all year', (language) => {
    setDateLanguage(language);
    for (let month = 0; month < 12; month += 1) {
      const date = dayjs(new Date(2026, month, 3));
      for (const format of ['ll', 'LL', 'L']) {
        expect(parseTypedDate(date.format(format)), date.format(format)).toBe(date.format('YYYY-MM-DD'));
      }
    }
  });

  it('takes nothing for a date that is not complete or does not exist', () => {
    setDateLanguage('de-DE');
    for (const typed of ['', '29', '29.12.', '29.12.26', '29. Dez.', '31.02.2026', '29. Foo 2026']) {
      expect(parseTypedDate(typed), typed).toBeNull();
    }
    expect(parseTypedDate('2026-12-29')).toBe('2026-12-29');
  });

  it('is how a date field reads what is typed', async () => {
    setDateLanguage('de-DE');
    const onChange = vi.fn();
    render(
      <MantineProvider theme={buildTheme('blueGray')}>
        <DatesProvider settings={{ locale: 'de-DE' }}>
          <DateInput label="Datum" valueFormat="ll" onChange={onChange} />
        </DatesProvider>
      </MantineProvider>
    );
    const field = screen.getByLabelText('Datum');
    await userEvent.type(field, '03.04.2026');
    expect(onChange).toHaveBeenLastCalledWith('2026-04-03');
    await userEvent.tab();
    expect(field).toHaveValue('3. Apr. 2026');
  });
});
