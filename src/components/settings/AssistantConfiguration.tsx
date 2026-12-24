import { Alert, Stack } from '@mantine/core';
import { IconAi } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { ImportBookingsConfiguration } from '@src/components/settings/ImportBookingsConfiguration.tsx';
import { OpenAIEndpointConfiguration } from '@src/components/settings/OpenAIEndpointConfiguration.tsx';

import type { ReactNode } from 'react';

const UsesAi = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <Stack>
      <Alert
        title={t('ai_usage_data_privacy_notice', 'AI Usage & Data Privacy')}
        icon={<IconAi />}
        variant="light"
        color="yellow"
      >
        {t(
          'ai_usage_notice_details',
          'Email import uses a large language model to extract information from email. All email content is sent to the AI provider you set up.'
        )}
      </Alert>
      {children}
    </Stack>
  );
};

export const AiProviderSection = () => (
  <UsesAi>
    <OpenAIEndpointConfiguration />
  </UsesAi>
);

export const EmailImportSection = () => (
  <UsesAi>
    <ImportBookingsConfiguration />
  </UsesAi>
);
