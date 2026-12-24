import { Alert, Stack } from '@mantine/core';
import { IconAlien } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { FlightInfoProviderSettings } from '@src/components/settings/FlightInfoProviderSettings.tsx';
import { MapSettings } from '@src/components/settings/MapSettings.tsx';
import { PushNotificationSettings } from '@src/components/settings/PushNotificationSettings.tsx';

export const ThirdPartyIntegrations = () => {
  const { t } = useTranslation();

  return (
    <Stack>
      <Alert title={t('data_privacy_notice', 'Data Privacy')} icon={<IconAlien />} variant="light" color="yellow">
        {t(
          'data_privacy_notice_details',
          'These integrations are offered as convenience. The service providers have not been vetted for their data privacy practices.'
        )}
      </Alert>
      <FlightInfoProviderSettings />
      <MapSettings />
      <PushNotificationSettings />
    </Stack>
  );
};
