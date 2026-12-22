import { Button, Select, SimpleGrid, TextInput } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { FormActions } from '@src/components/util/FormActions.tsx';
import { countryOptions } from '@src/lib/countries.ts';
import { needsPassportNumber, newPassportId } from '@src/lib/passports.ts';

import type { UseFormReturnType } from '@mantine/form';
import type { TravellerPassport } from '@src/types/trips.ts';

/** The fields of one passport, at `path` in a form: `passports.0`, or the form's own values with ''. */
export const PassportFields = ({
  form,
  path = '',
  autoFocus = false,
  numberRequired = true,
}: {
  form: UseFormReturnType<any>;
  path?: string;
  autoFocus?: boolean;
  numberRequired?: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const countries = useMemo(() => countryOptions(i18n.language), [i18n.language]);
  const at = (field: string) => (path ? `${path}.${field}` : field);
  const valueAt = (fieldPath: string) =>
    fieldPath
      .split('.')
      .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], form.getValues());

  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" verticalSpacing="xs">
      <TextInput
        label={t('passport_number', 'Passport number')}
        placeholder="X1234567"
        required={numberRequired}
        autoFocus={autoFocus}
        autoComplete="off"
        key={form.key(at('number'))}
        {...form.getInputProps(at('number'))}
      />
      <Select
        label={t('passport_issuing_country', 'Issuing country')}
        placeholder={t('select_country', 'Choose a country')}
        data={countries}
        searchable
        clearable
        key={form.key(at('issuingCountry'))}
        {...form.getInputProps(at('issuingCountry'))}
        onChange={(value) => {
          form.setFieldValue(at('issuingCountry'), value || undefined);
          // most people hold a passport of the country that issued it
          if (value && !valueAt(at('nationality'))) form.setFieldValue(at('nationality'), value);
        }}
      />
      <Select
        label={t('passport_nationality', 'Nationality')}
        placeholder={t('select_country', 'Choose a country')}
        data={countries}
        searchable
        clearable
        key={form.key(at('nationality'))}
        {...form.getInputProps(at('nationality'))}
      />
      <div />
      <DateInput
        label={t('passport_field_issue_date', 'Issue date')}
        placeholder={t('pick_date', 'Pick a date')}
        valueFormat="ll"
        clearable
        key={form.key(at('issueDate'))}
        {...form.getInputProps(at('issueDate'))}
      />
      <DateInput
        label={t('passport_field_expiry_date', 'Expiry date')}
        placeholder={t('pick_date', 'Pick a date')}
        valueFormat="ll"
        clearable
        key={form.key(at('expiryDate'))}
        {...form.getInputProps(at('expiryDate'))}
      />
    </SimpleGrid>
  );
};

/** One passport on its own: added with one click from a traveler's row, or edited there. */
export const PassportForm = ({
  passport,
  onSubmit,
  onCancel,
  saving = false,
}: {
  passport?: TravellerPassport;
  onSubmit: (passport: TravellerPassport) => void;
  onCancel: () => void;
  saving?: boolean;
}) => {
  const { t } = useTranslation();
  const numberRequired = !passport || needsPassportNumber(passport, [passport]);
  const form = useForm<TravellerPassport>({
    mode: 'uncontrolled',
    initialValues: passport || { id: newPassportId(), number: '' },
    validate: {
      number: (value) =>
        value?.trim() || !numberRequired ? null : t('passport_number_required', 'Enter the passport number'),
    },
  });

  return (
    <form onSubmit={form.onSubmit((values) => onSubmit({ ...values, number: values.number.trim() }))}>
      <PassportFields form={form} autoFocus numberRequired={numberRequired} />
      <FormActions>
        <Button variant="default" onClick={onCancel}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button type="submit" loading={saving}>
          {t('save', 'Save')}
        </Button>
      </FormActions>
    </form>
  );
};
