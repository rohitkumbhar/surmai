import { Button, Group, PasswordInput, Select, Skeleton } from '@mantine/core';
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
};

const settingsKey = 'flight_info_provider';

export const FlightInfoProviderSettings = () => {
  const { t } = useTranslation();
  const { data: flightInfo, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: () => getSettingsForKey<FlightInfoProviderSettings>(settingsKey),
  });

  const [opened, { open: openForm, close: closeForm }] = useDisclosure(flightInfo?.enabled);
  const [apiKeyRequired, setApiKeyRequired] = useState(flightInfo?.provider === 'flightaware');

  const form = useForm<FlightInfoProviderSettings>({
    mode: 'uncontrolled',
    initialValues: {
      enabled: !!flightInfo?.enabled,
      provider: flightInfo?.provider,
      apiKey: flightInfo?.apiKey,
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
    });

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

  const handleSubmission = async (values: FlightInfoProviderSettings) => {
    const payload = {
      enabled: values.enabled,
      provider: values.provider,
      apiKey: values.apiKey,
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
            miw={'300px'}
            key={form.key('apiKey')}
            {...form.getInputProps('apiKey')}
          />
        </Group>
      </SettingCard>
    </form>
  );
};
