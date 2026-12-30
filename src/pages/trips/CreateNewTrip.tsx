import { Button, Container, Paper, Text, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { EditTripBasicForm } from '@src/components/trip/basic/EditTripBasicForm.tsx';
import { basicInfoFormValidation } from '@src/components/trip/basic/validation.ts';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { createTrip } from '@src/lib/api';
import { toNewTrip } from '@src/lib/newTrip.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';

import type { CreateTripForm } from '@src/types/trips.ts';

export const CreateNewTrip = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [creatingTrip, setCreatingTrip] = useState<boolean>(false);
  const { user } = useCurrentUser();

  const form = useForm<CreateTripForm>({
    mode: 'uncontrolled',
    initialValues: {
      name: '',
      description: undefined,
      dateRange: [null, null],
      destinations: [],
      participants: [],
      budgetAmount: undefined,
      budgetCurrency: user?.currencyCode || 'USD',
    },
    validate: basicInfoFormValidation,
  });
  // The form does not render again for the second date, and the button would stay disabled
  form.useWatchValue('dateRange');

  return (
    <Container py="sm" px={0} size="xl">
      <Header>
        <Text size="md" fw={650}>
          {t('trip_new', 'Start A New Trip')}
        </Text>
      </Header>

      <form
        onSubmit={form.onSubmit(async (values) => {
          setCreatingTrip(true);
          const data = toNewTrip(values, user?.id || '');

          createTrip(data)
            .then((trip) => {
              navigate(`/trips/${trip.id}`);
            })
            .catch((err) => {
              showErrorNotification({
                error: err,
                title: t('trip_failed', 'Error'),
                message: t('trip_failed_details', 'Unable to create trip'),
              });
            })
            .finally(() => {
              setCreatingTrip(false);
            });
        })}
      >
        <Paper withBorder radius="lg" p="lg" maw={760}>
          <Title order={1} size="h3">
            {t('trip_basic_information', 'Basic Information')}
          </Title>
          <Text size="sm" c="dimmed">
            {t('add_basic_info_to_start', 'Enter some basic information about your trip to get started')}
          </Text>
          <EditTripBasicForm form={form} />
          <FormActions>
            <Button variant="default" onClick={() => navigate(-1)}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button disabled={!form.isValid()} loading={creatingTrip} type={'submit'}>
              {t('create_trip', 'Create Trip')}
            </Button>
          </FormActions>
        </Paper>
      </form>
    </Container>
  );
};
