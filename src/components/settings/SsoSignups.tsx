import { Alert } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { disableUserSignups, enableSsoSignups, SSO_SIGNUP_RULE } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel } from '@src/types/auth.ts';

/** Whether signing in through SSO makes an account, while the registration form is off. */
export const SsoSignups = ({ userModel, refetch }: { userModel: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const signupsEnabled = userModel.createRule === '';
  const ssoOnly = userModel.createRule === SSO_SIGNUP_RULE;
  const provider = userModel.oauth2?.providers?.[0];
  // Google, Apple and Microsoft let anyone make an account, a server's own provider does not
  const anyone = ssoOnly && provider?.name !== 'oidc';

  const save = (enabled: boolean) => {
    (enabled ? enableSsoSignups() : disableUserSignups())
      .then(() => refetch())
      .then(() => {
        showSaveSuccessNotification({
          title: t('settings', 'Settings'),
          message: enabled
            ? t('sso_signups_enabled', 'Signups through SSO enabled')
            : t('sso_signups_disabled', 'Signups through SSO disabled'),
        });
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title: t('settings', 'Settings'),
          message: t('sso_signups_failed', 'Signups through SSO could not be changed'),
        });
      });
  };

  return (
    <SettingCard
      title={t('sso_signups_title', 'Signups through SSO')}
      description={
        signupsEnabled
          ? t('sso_signups_included', 'Included while New User Signups is on')
          : t(
              'sso_signups_description',
              'Create an account when someone signs in via SSO for the first time. The registration form stays off.'
            )
      }
      toggle={{
        checked: signupsEnabled || ssoOnly,
        disabled: signupsEnabled,
        onChange: (event) => save(event.currentTarget.checked),
      }}
    >
      {anyone && (
        <Alert
          color="orange"
          variant="light"
          icon={<IconAlertTriangle size={18} />}
          title={t('sso_signups_anyone_title', 'Anyone who can sign in with {{ name }} can create an account', {
            name: provider?.displayName || provider?.name,
          })}
        >
          {t('sso_signups_anyone_desc', 'To let in only some people, limit who can sign in at the provider.')}
        </Alert>
      )}
    </SettingCard>
  );
};
