import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';

/**
 * For actions only the server can do, such as storing files, inviting people
 * or looking up a flight. While offline they are disabled, with the reason.
 */
export const useNeedsServer = () => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();

  return {
    offline,
    reason: offline ? t('offline_needs_server', 'Needs a connection to your server') : undefined,
  };
};
