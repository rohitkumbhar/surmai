import { Alert } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { disableUserSignups, enableUserSignups } from '@src/lib/api';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel } from '@src/types/auth.ts';

export const NewUserSignups = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const signupsEnabled = userModel?.createRule === '';
  // Travelers and trips are matched to accounts by email address
  const anyAddress = signupsEnabled && !userModel?.authRule?.includes('verified');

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
    >
      {anyAddress && (
        <Alert
          color="orange"
          variant="light"
          icon={<IconAlertTriangle size={18} />}
          title={t('signups_unverified_title', 'Anyone can sign up with someone else’s email address')}
        >
          {t(
            'signups_unverified_desc',
            'Whoever signs up with a traveler’s address before they do gets their trips, passports and files. Turn on Require Verified Email, which needs SMTP to be set up below, or turn signups off. If people sign in through OIDC instead, the provider has to verify email addresses, and password login has to be off.'
          )}
        </Alert>
      )}
    </SettingCard>
  );
};
