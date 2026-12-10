import { Card, Group, Switch, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { getSmtpSettings, setEmailVerificationRequired } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import classes from '@src/pages/Settings/Settings.module.css';

import type { UserModel } from '@src/types/auth.ts';

export const RequireVerifiedEmail = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const required = !!userModel?.authRule?.includes('verified');
  // the same query as the mail settings form, so saving that form updates this switch
  const { data: smtp } = useQuery({ queryKey: ['getSmtpSettings'], queryFn: () => getSmtpSettings() });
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
    <Card w={'100%'}>
      <Group justify="space-between" className={classes.item} gap="xl" wrap="nowrap">
        <div>
          <Text>{title}</Text>
          <Text size="sm" c="dimmed">
            {t(
              'require_verified_email_description',
              'Only verified addresses can sign in. Turning this on or off signs everyone out, and existing users verify at their next sign-in. Send a test email first.'
            )}
          </Text>
          {!smtp?.enabled && (
            <Text size="sm" c="dimmed">
              {t('require_verified_email_needs_smtp', 'Set up email below to use this.')}
            </Text>
          )}
        </div>

        <Switch
          aria-label={title}
          onLabel="ON"
          offLabel="OFF"
          className={classes.switch}
          size="lg"
          checked={required}
          // turning it off stays possible if mail has been switched off since
          disabled={!required && !smtp?.enabled}
          onChange={(event) => change(event.currentTarget.checked)}
        />
      </Group>
    </Card>
  );
};
