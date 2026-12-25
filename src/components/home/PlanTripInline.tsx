import { Anchor, Button, Text, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/home/Home.module.css';
import { PlaceMultiSelect } from '@src/components/places/PlaceMultiSelect.tsx';
import { basicInfoFormValidation } from '@src/components/trip/basic/validation.ts';
import { DatePickerInput } from '@src/components/util/DateFields.tsx';
import { createTrip } from '@src/lib/api';
import { toNewTrip } from '@src/lib/newTrip.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';

import type { UseFormReturnType } from '@mantine/form';
import type { CreateTripForm } from '@src/types/trips.ts';

/**
 * A trip needs a name, places and dates; everything else can come later. This
 * starts one without leaving the home page.
 */
export const PlanTripInline = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState(false);

  const form = useForm<CreateTripForm>({
    mode: 'uncontrolled',
    initialValues: { name: '', dateRange: [null, null], destinations: [], budgetCurrency: user?.currencyCode || 'USD' },
    validate: {
      ...basicInfoFormValidation,
      name: (value: string) => (value.trim() ? null : t('trip_name_required', 'Give the trip a name')),
    },
  });

  return (
    <section className={classes.panel} aria-labelledby="plan-trip-title">
      <header className={classes.panelHead}>
        <h2 id="plan-trip-title" className={classes.panelTitle}>
          {t('home_plan_trip', 'Plan a trip')}
        </h2>
        <span className={classes.grow} />
        <Text size="xs" c="dimmed" visibleFrom="sm">
          {t('home_plan_trip_hint', 'Everything else can be added once it exists')}
        </Text>
      </header>
      <form
        className={classes.planForm}
        data-compact-form="true"
        onSubmit={form.onSubmit(async (values) => {
          setSaving(true);
          try {
            const trip = await createTrip(toNewTrip(values, user?.id || ''));
            navigate(`/trips/${trip.id}`);
          } catch (err) {
            showErrorNotification({
              error: err,
              title: t('trip_failed', 'Error'),
              message: t('trip_failed_details', 'Unable to create trip'),
            });
          } finally {
            setSaving(false);
          }
        })}
      >
        <TextInput
          label={t('trip_name', 'Name')}
          placeholder={t('trip_name_placeholder', 'e.g. Summer in Costa Rica')}
          required
          key={form.key('name')}
          {...form.getInputProps('name')}
        />
        <PlaceMultiSelect propName={'destinations'} form={form as UseFormReturnType<unknown>} />
        <DatePickerInput
          type="range"
          allowSingleDateInRange
          valueFormat={'ll'}
          required
          label={t('trip_dates', 'Trip Dates')}
          placeholder={t('home_plan_dates', 'Start – end')}
          key={form.key('dateRange')}
          {...form.getInputProps('dateRange')}
        />
        <Button type="submit" loading={saving} leftSection={<IconPlus size={16} />} className={classes.planSubmit}>
          {t('create_trip', 'Create Trip')}
        </Button>
      </form>
      <Text size="xs" c="dimmed" className={classes.planFoot}>
        {t('home_plan_more', 'Budget, travelers and a description:')}{' '}
        <Anchor component={Link} to="/trips/create" size="xs" fw={600}>
          {t('home_plan_full_form', 'the full form')}
        </Anchor>
      </Text>
    </section>
  );
};
