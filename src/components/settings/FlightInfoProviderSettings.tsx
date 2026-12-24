import { Button, Group, NumberInput, PasswordInput, Select, Skeleton, Stack, Switch, Text } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

export type FlightInfoProviderSettings = {
  enabled: boolean;
  provider?: 'adsdb_com' | 'flightaware';
  apiKey?: string;
  /** Tells people about changes to their flights */
  alerts?: boolean;
  /** Lookups a month after which that ends; the server has a default */
  monthlyLookups?: number | string;
};

const settingsKey = 'flight_info_provider';

/** As in backend/settings/flight_alerts.go */
const DEFAULT_MONTHLY_LOOKUPS = 900;

export const FlightInfoProviderSettings = () => {
  const { t } = useTranslation();
  const { data: flightInfo, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: () => getSettingsForKey<FlightInfoProviderSettings>(settingsKey),
  });

  const { data: lookups } = useQuery({
    queryKey: ['getSettingsForKey', 'flight_lookups'],
    queryFn: async () => (await getSettingsForKey<{ month: string; count: number }>('flight_lookups')) || null,
  });
  // Counted by the month in UTC
  const usedThisMonth = lookups?.month === new Date().toISOString().slice(0, 7) ? lookups.count : 0;

  const [opened, { open: openForm, close: closeForm }] = useDisclosure(flightInfo?.enabled);
  const [apiKeyRequired, setApiKeyRequired] = useState(flightInfo?.provider === 'flightaware');
  const [alerts, setAlerts] = useState(!!flightInfo?.alerts);

  const form = useForm<FlightInfoProviderSettings>({
    mode: 'uncontrolled',
    initialValues: {
      enabled: !!flightInfo?.enabled,
      provider: flightInfo?.provider,
      apiKey: flightInfo?.apiKey,
      alerts: !!flightInfo?.alerts,
      monthlyLookups: flightInfo?.monthlyLookups || DEFAULT_MONTHLY_LOOKUPS,
    },
  });

  useEffect(() => {
    if (!flightInfo) {
      return;
    }

    // Fill the form in whether or not the integration is enabled: the values
    // are still stored, and saving a form that was never filled in would
    // write blanks over them.
    form.setValues({
      enabled: !!flightInfo.enabled,
      provider: flightInfo.provider,
      apiKey: flightInfo.apiKey,
      alerts: !!flightInfo.alerts,
      monthlyLookups: flightInfo.monthlyLookups || DEFAULT_MONTHLY_LOOKUPS,
    });
    setApiKeyRequired(flightInfo.provider === 'flightaware');
    setAlerts(!!flightInfo.alerts);

    if (flightInfo.enabled) {
      openForm();
    } else {
      closeForm();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flightInfo, openForm, closeForm]);

  form.watch('enabled', ({ value }) => {
    if (value) {
      openForm();
    } else {
      closeForm();
    }
  });

  form.watch('provider', ({ value }) => {
    setApiKeyRequired(value === 'flightaware');
  });

  form.watch('alerts', ({ value }) => setAlerts(!!value));

  const handleSubmission = async (values: FlightInfoProviderSettings) => {
    const payload = {
      // What is not in this form stays, such as an address set by hand
      ...flightInfo,
      enabled: values.enabled,
      provider: values.provider,
      apiKey: values.apiKey,
      ...(values.provider === 'flightaware' && {
        alerts: values.alerts || undefined,
        ...(values.alerts && { monthlyLookups: Number(values.monthlyLookups) || DEFAULT_MONTHLY_LOOKUPS }),
      }),
    };

    setSettingsForKey(settingsKey, payload)
      .then(() => {
        showSaveSuccessNotification({
          title: t('flight_info_provider', 'Flight Info Provider'),
          message: t('flight_info_provider_success', 'Updated flight information provider configuration'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('flight_info_provider_failed', 'Error occurred while saving flight info provider'),
          error,
        });
      });
  };

  if (!flightInfo) {
    return <Skeleton></Skeleton>;
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmission)}>
      <SettingCard
        title={t('enable_flight_info', 'Enable Flight Information Integration')}
        description={t(
          'enable_flight_info_description',
          'Allow loading of flight information from third party services'
        )}
        toggleKey={form.key('enabled')}
        toggle={form.getInputProps('enabled', { type: 'checkbox' })}
        expanded={opened}
        actions={
          <>
            <Button
              type={'submit'}
              w={'min-content'}
              leftSection={<IconDeviceFloppy size={14} />}
              disabled={!form.isDirty()}
            >
              {t('save', 'Save')}
            </Button>
          </>
        }
      >
        <Group>
          <Select
            label={t('flight_info_provider', 'Flight Info Provider')}
            description={t('flight_info_provider_desc', 'Select Flight Info Provider')}
            miw={'200px'}
            required
            data={[
              { value: 'adsbdb', label: 'adsbdb.com' },
              { value: 'flightaware', label: 'flightaware.com' },
            ]}
            key={form.key('provider')}
            {...form.getInputProps('provider')}
          />

          <PasswordInput
            name={'apiKey'}
            label={t('api_key', 'API Key')}
            description={t('api_key_desc', 'API Key for the integration')}
            required={apiKeyRequired}
            withAsterisk={apiKeyRequired}
            miw="min(300px, 100%)"
            key={form.key('apiKey')}
            {...form.getInputProps('apiKey')}
          />
        </Group>
        <Text size="sm" c="dimmed" mt="sm" data-testid="flight-status-note">
          {apiKeyRequired
            ? t(
                'flight_status_flightaware_note',
                'FlightAware also gives the status of a flight on the day it flies: on time or late, gate and terminal. While someone has the trip open, Surmai asks at most once every 10 minutes for each flight, and each lookup uses your FlightAware API calls.'
              )
            : t(
                'flight_status_adsbdb_note',
                'adsbdb.com has routes only, so flights show no gate or delay on the day they fly. FlightAware does.'
              )}
        </Text>
        {apiKeyRequired && (
          <Stack gap="sm" mt="md">
            <Switch
              label={t('flight_alerts', 'Tell people when their flight changes')}
              description={t(
                'flight_alerts_desc',
                'Gate, delays, cancellations and baggage claim, from 24 hours before a flight leaves until it lands. Flights are only followed for people who get notifications on a phone or computer, so those have to be on as well, under Notifications.'
              )}
              key={form.key('alerts')}
              {...form.getInputProps('alerts', { type: 'checkbox' })}
            />
            {alerts && (
              <NumberInput
                label={t('flight_lookups_limit', 'Lookups a month')}
                description={t(
                  'flight_lookups_limit_desc',
                  'A flight takes about 40. When the month reaches this number, Surmai stops following flights until the next. {{used}} used this month.',
                  { used: usedThisMonth }
                )}
                min={1}
                max={1000000}
                allowDecimal={false}
                allowNegative={false}
                required
                maw={400}
                key={form.key('monthlyLookups')}
                {...form.getInputProps('monthlyLookups')}
              />
            )}
          </Stack>
        )}
      </SettingCard>
    </form>
  );
};
