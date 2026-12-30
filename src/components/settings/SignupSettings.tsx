import { Alert, Anchor, SegmentedControl, Stack, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { setWhoCanSignUp, whoCanSignUp } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserModel, WhoCanSignUp } from '@src/types/auth.ts';

export const SignupSettings = ({ userModel, refetch }: { userModel?: UserModel; refetch: () => void }) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const title = t('signups_who_title', 'Who can create an account');

  const who = userModel && whoCanSignUp(userModel);
  const provider = userModel?.oauth2?.enabled ? userModel.oauth2.providers?.[0] : undefined;
  // Travelers and trips are matched to accounts by email address
  const anyAddress = (who === 'public' || who === 'everyone') && !userModel?.authRule?.includes('verified');
  // Google, Apple and Microsoft let anyone make an account, a server's own provider does not
  const anyoneAtProvider = who === 'sso' && provider && provider.name !== 'oidc';

  const descriptions: Record<WhoCanSignUp, string> = {
    administrators: t('signups_administrators_desc', 'New people need an invitation from an administrator.'),
    sso: t(
      'signups_sso_desc',
      'Signing in through SSO for the first time creates an account. The registration form is off.'
    ),
    public: t('signups_public_desc', 'Anyone who can open this site can create an account with the registration form.'),
    everyone: t(
      'signups_everyone_desc',
      'Anyone who can open this site can create an account, with the registration form or through SSO.'
    ),
    custom: t('signups_custom_desc', 'A rule set in the PocketBase dashboard decides this.'),
  };

  const change = (value: string) => {
    setWhoCanSignUp(value as Exclude<WhoCanSignUp, 'custom'>)
      .then(() => refetch())
      .then(() => {
        showSaveSuccessNotification({
          title: t('settings', 'Settings'),
          message: t('signups_who_saved', 'Changed who can create an account'),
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
    <SettingCard title={title} description={t('signups_who_desc', 'Administrators can always invite people')}>
      <Stack gap="sm">
        <SegmentedControl
          fullWidth
          aria-label={title}
          orientation={isMobile ? 'vertical' : 'horizontal'}
          disabled={!userModel}
          value={who || ''}
          onChange={change}
          data={[
            { value: 'administrators', label: t('signups_administrators', 'Administrators only') },
            { value: 'sso', label: t('signups_sso', 'SSO (OIDC) only'), disabled: !provider },
            { value: 'public', label: t('signups_public', 'Public signup') },
            { value: 'everyone', label: t('signups_everyone', 'Public and SSO'), disabled: !provider },
          ]}
        />
        {who && <Text size="sm">{descriptions[who]}</Text>}
        {who === 'public' && provider && (
          <Text size="sm">{t('signups_public_sso', 'SSO only signs in people who already have an account.')}</Text>
        )}
        {userModel && !provider && who !== 'sso' && (
          <Anchor component={Link} to="/settings#sso" size="sm">
            {t('signups_sso_needs_setup', 'Set up single sign-on to let people sign up through SSO')}
          </Anchor>
        )}
        {who === 'sso' && !provider && (
          <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />}>
            <Anchor component={Link} to="/settings#sso" size="sm">
              {t('signups_sso_off', 'Single sign-on is off, so only invited people can create an account.')}
            </Anchor>
          </Alert>
        )}
        {anyoneAtProvider && (
          <Alert
            color="orange"
            variant="light"
            icon={<IconAlertTriangle size={18} />}
            title={t('sso_signups_anyone_title', 'Anyone who can sign in with {{ name }} can create an account', {
              name: provider.displayName || provider.name,
            })}
          >
            {t('sso_signups_anyone_desc', 'To let in only some people, limit who can sign in at the provider.')}
          </Alert>
        )}
        {anyAddress && (
          <Alert
            color="orange"
            variant="light"
            icon={<IconAlertTriangle size={18} />}
            title={t('signups_unverified_title', 'Anyone can sign up with someone else’s email address')}
          >
            {t(
              'signups_unverified_desc',
              'Whoever signs up with a traveler’s address before they do gets their trips, passports and files. Turn on Require Verified Email, or do not allow public signup.'
            )}
          </Alert>
        )}
      </Stack>
    </SettingCard>
  );
};
