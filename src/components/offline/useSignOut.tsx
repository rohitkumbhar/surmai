import { Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { logoutCurrentUser } from '@src/lib/api';
import { getConflicts, getOutbox } from '@src/lib/offline/outbox.ts';
import { syncChanges } from '@src/lib/offline/upload.ts';

/** Signing out removes the saved trips and any changes not yet sent, which is worth a warning. */
export const useSignOut = () => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const signOut = async () => {
    await logoutCurrentUser();
    navigate(0);
  };

  return async () => {
    if (!offline) {
      // Whatever can still be sent is sent first
      await syncChanges().catch(() => {});
    }
    const unsent = (await getOutbox()).length + (await getConflicts()).length;

    if (!offline && unsent === 0) {
      return signOut();
    }

    openConfirmModal({
      title:
        unsent > 0
          ? t('offline_signout_unsent_title', 'Changes not sent')
          : t('offline_signout_title', 'Sign out while offline?'),
      children: (
        <>
          {unsent > 0 && (
            <Text size="sm" mb="sm" fw={500}>
              {t(
                'offline_signout_unsent_desc',
                '{{count}} changes made on this device have not reached your server. Signing out deletes them.',
                { count: unsent }
              )}
            </Text>
          )}
          {offline && (
            <Text size="sm">
              {t(
                'offline_signout_desc',
                'Saved trips are removed from this device, and you cannot sign in again until the server can be reached.'
              )}
            </Text>
          )}
        </>
      ),
      labels: {
        confirm: unsent > 0 ? t('offline_signout_discard', 'Sign out and delete them') : t('logout', 'Logout'),
        cancel: t('cancel', 'Cancel'),
      },
      confirmProps: { color: 'red' },
      onConfirm: signOut,
    });
  };
};
