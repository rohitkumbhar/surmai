import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { disableUserSignups, enableUserSignups } from '@src/lib/api';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel } from '@src/types/auth.ts';

export const NewUserSignups = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const signupsEnabled = userModel?.createRule === '';

  return (
    <SettingCard
      title={t('new_user_signups_title', 'New User Signups')}
      description={t('new_user_signups_description', 'Allow users to sign up via the registration form')}
      toggle={{
        checked: signupsEnabled,
        onChange: (event) => {
          const enabled = event.currentTarget.checked;
          if (!enabled) {
            disableUserSignups()
              .then(() => refetch())
              .then(() => {
                showSaveSuccessNotification({
                  title: t('settings', 'Settings'),
                  message: t('user_signups_disabled', 'User signups disabled'),
                });
              });
          } else {
            enableUserSignups()
              .then(() => refetch())
              .then(() => {
                showSaveSuccessNotification({
                  title: t('settings', 'Settings'),
                  message: t('user_signups_enabled', 'User signups enabled'),
                });
              });
          }
        },
      }}
    />
  );
};
