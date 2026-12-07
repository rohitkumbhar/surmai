import { Badge, Tooltip } from '@mantine/core';
import { IconWifiOff } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';

/** Stays in the header for as long as the server cannot be reached. */
export const ConnectionStatus = () => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();

  if (!offline) return null;

  return (
    <Tooltip label={t('offline_status_desc', 'The server cannot be reached. Showing data saved on this device.')}>
      <Badge color="orange" variant="filled" size="lg" leftSection={<IconWifiOff size={14} />} role="status">
        {t('offline', 'Offline')}
      </Badge>
    </Tooltip>
  );
};
