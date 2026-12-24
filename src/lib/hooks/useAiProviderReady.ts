import { useQuery } from '@tanstack/react-query';

import { getSettingsForKey } from '@src/lib/api';

import type { OpenAIEndpointConfig } from '@src/components/settings/OpenAIEndpointConfiguration.tsx';

/** Whether the AI provider can read emails; the server checks the same in AssistantReady. */
export const useAiProviderReady = () => {
  const { data, isPending } = useQuery({
    queryKey: ['getSettingsForKey', 'openai_endpoint_config'],
    queryFn: () => getSettingsForKey<OpenAIEndpointConfig>('openai_endpoint_config'),
  });
  return { ready: !!data?.enabled && !!data.endpoint && !!data.model, isPending };
};
