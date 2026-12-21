import { Accordion, Button, Container, Group, rem, Text } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconInfoSquare } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { EditTripBasicForm } from '@src/components/trip/basic/EditTripBasicForm.tsx';
import { basicInfoFormValidation } from '@src/components/trip/basic/validation.ts';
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

  return (
    <Container py="xl" px="xs">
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
        <Accordion chevronPosition="right" variant="contained" value="basic_info">
          <Accordion.Item value={'basic_info'} key={'basic_info'}>
            <Accordion.Control
              icon={
                <IconInfoSquare
                  style={{
                    color: 'var(--mantine-primary-color-6)',
                    width: rem(40),
                    height: rem(40),
                  }}
                />
              }
            >
              <Group wrap="nowrap">
                <div>
                  <Text>{t('trip_basic_information', 'Basic Information')}</Text>
                  <Text size="sm" c="dimmed" fw={400}>
                    {t('add_basic_info_to_start', 'Enter some basic information about your trip to get started')}
                  </Text>
                </div>
              </Group>
            </Accordion.Control>
            <Accordion.Panel>
              <EditTripBasicForm form={form} />
              <Group mt="xl" justify={'flex-end'}>
                <Button disabled={!form.isValid()} loading={creatingTrip} type={'submit'}>
                  {t('create_trip', 'Create Trip')}
                </Button>
              </Group>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      </form>
    </Container>
  );
};
