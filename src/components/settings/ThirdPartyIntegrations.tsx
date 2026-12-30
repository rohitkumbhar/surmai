import { Alert, Stack } from '@mantine/core';
import { IconAlien } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { AirTrailSettingsCard } from '@src/components/settings/AirTrailSettings.tsx';
import { FlightInfoProviderSettings } from '@src/components/settings/FlightInfoProviderSettings.tsx';
import { MapTilesSettingsCard } from '@src/components/settings/MapSettings.tsx';
import { PlacesExplorerSettingsCard } from '@src/components/settings/PlacesExplorerSettings.tsx';

import type { ReactNode } from 'react';

/** What an administrator should know before turning on any service of someone else */
const ThirdParty = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <Stack>
      <Alert title={t('data_privacy_notice', 'Data Privacy')} icon={<IconAlien />} variant="light" color="yellow">
        {t(
          'data_privacy_notice_details',
          'These integrations are offered as convenience. The service providers have not been vetted for their data privacy practices.'
        )}
      </Alert>
      {children}
    </Stack>
  );
};

export const FlightIntegration = () => (
  <ThirdParty>
    <FlightInfoProviderSettings />
    <AirTrailSettingsCard />
  </ThirdParty>
);

export const MapIntegration = () => (
  <ThirdParty>
    <MapTilesSettingsCard />
    <PlacesExplorerSettingsCard />
  </ThirdParty>
);
