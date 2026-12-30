import { Alert, Button, Stack, Text } from '@mantine/core';
import { IconInfoCircle, IconMail } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSmtpSettings, setEmailVerificationRequired, whoCanSignUp } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel } from '@src/types/auth.ts';

export const RequireVerifiedEmail = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const required = !!userModel?.authRule?.includes('verified');
  // the same query as the mail settings form, so saving that form updates this switch
  const { data: smtp } = useQuery({ queryKey: ['getSmtpSettings'], queryFn: () => getSmtpSettings() });
  const mailIsOff = !!smtp && !smtp.enabled;
  const oidcSignups = !!userModel && ['oidc', 'everyone'].includes(whoCanSignUp(userModel));
  const title = t('require_verified_email_title', 'Require Verified Email');

  const change = (enabled: boolean) => {
    setEmailVerificationRequired(enabled)
      .then(() => refetch())
      .then(() => {
        showSaveSuccessNotification({
          title: t('settings', 'Settings'),
          message: enabled
            ? t('require_verified_email_enabled', 'Verified email is now required')
            : t('require_verified_email_disabled', 'Verified email is no longer required'),
        });
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title,
          message: t('require_verified_email_failed', 'The setting could not be changed'),
        });
      });
  };

  return (
    <SettingCard
      title={title}
      description={t(
        'require_verified_email_description',
        'Only verified addresses can sign in. Turning this on or off signs everyone out, and existing users verify at their next sign-in. Send a test email first.'
      )}
      toggle={{
        'aria-label': title,
        checked: required,
        // turning it off stays possible if mail has been switched off since
        disabled: !required && !smtp?.enabled,
        onChange: (event) => change(event.currentTarget.checked),
      }}
    >
      {(mailIsOff || oidcSignups) && (
        <Stack gap="sm">
          {mailIsOff && (
            <Alert color="orange" variant="light" icon={<IconMail size={18} />}>
              <Stack gap="xs">
                <Text size="sm">
                  {required
                    ? t(
                        'require_verified_email_smtp_off',
                        'The mail server is off, so nobody can get the link that verifies their address.'
                      )
                    : t('require_verified_email_needs_mail_server', 'This needs a mail server.')}
                </Text>
                <Button component={Link} to="/settings#mail-server" size="xs" ml="auto">
                  {t('require_verified_email_set_up_smtp', 'Set up the mail server')}
                </Button>
              </Stack>
            </Alert>
          )}
          {oidcSignups && (
            <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />}>
              {t(
                'require_verified_email_oidc',
                'For accounts made through OIDC, the provider has to verify the email address. Surmai does not send them a link.'
              )}
            </Alert>
          )}
        </Stack>
      )}
    </SettingCard>
  );
};
