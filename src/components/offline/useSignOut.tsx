import { Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { logoutCurrentUser } from '@src/lib/api';

/** Signing out removes the saved trips, which is worth a warning offline. */
export const useSignOut = () => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const signOut = async () => {
    await logoutCurrentUser();
    navigate(0);
  };

  return () => {
    if (!offline) {
      return signOut();
    }
    openConfirmModal({
      title: t('offline_signout_title', 'Sign out while offline?'),
      children: (
        <Text size="sm">
          {t(
            'offline_signout_desc',
            'Saved trips are removed from this device, and you cannot sign in again until the server can be reached.'
          )}
        </Text>
      ),
      labels: { confirm: t('logout', 'Logout'), cancel: t('cancel', 'Cancel') },
      confirmProps: { color: 'red' },
      onConfirm: signOut,
    });
  };
};
