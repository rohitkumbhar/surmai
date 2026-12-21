import { Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { disablePasswordAuth, enablePasswordAuth } from '@src/lib/api';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel } from '@src/types/auth.ts';

export const PasswordAuthLogin = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();

  return (
    <SettingCard
      title={t('password_auth_toggle_label', 'Enable Password Login')}
      description={t('password_auth_toggle_description', 'Allow users to sign in via email and password')}
      toggle={{
        checked: userModel?.passwordAuth?.enabled,
        onChange: (event) => {
          const enabled = event.currentTarget.checked;
          if (enabled) {
            enablePasswordAuth()
              .then(() => refetch())
              .then(() => {
                showSaveSuccessNotification({
                  title: t('settings', 'Settings'),
                  message: t('password_auth_enabled', 'Password authentication enabled'),
                });
              });
          } else {
            openConfirmModal({
              title: t('password_auth_disable_confirm_title', 'Disable Password Login'),
              confirmProps: { color: 'red' },
              children: (
                <Text size="sm">
                  {t(
                    'disable_password_auth_confirmation',
                    'Disabling password login will prevent superusers from logging in. Turn this setting back on in the PocketBase admin console.'
                  )}
                </Text>
              ),
              labels: {
                confirm: t('confirm', 'Confirm'),
                cancel: t('cancel', 'Cancel'),
              },
              onCancel: () => {},
              onConfirm: () => {
                disablePasswordAuth()
                  .then(() => refetch())
                  .then(() => {
                    showSaveSuccessNotification({
                      title: t('settings', 'Settings'),
                      message: t('password_auth_disabled', 'Password authentication disabled'),
                    });
                  });
              },
            });
          }
        },
      }}
    />
  );
};
