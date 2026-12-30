import { Alert, Button, SegmentedControl, Stack, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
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
  const title = t('signups_who_title', 'How people sign up and sign in');

  const who = userModel && whoCanSignUp(userModel);
  const provider = userModel?.oauth2?.enabled ? userModel.oauth2.providers?.[0] : undefined;
  const passwordLogin = !!userModel?.passwordAuth?.enabled;
  // Settings from before the choices, or from the PocketBase dashboard, stay until someone picks one
  const isChoice = who !== 'custom' && passwordLogin === (who !== 'oidc');
  // Travelers and trips are matched to accounts by email address
  const anyAddress = (who === 'public' || who === 'everyone') && !userModel?.authRule?.includes('verified');
  // Google, Apple and Microsoft let anyone make an account, a server's own provider does not
  const anyoneAtProvider = who === 'oidc' && provider && provider.name !== 'oidc';

  const descriptions: Record<WhoCanSignUp, string> = {
    administrators: t(
      'signups_invitation_only_desc',
      'Nobody can create an account on their own. Administrators invite people under Users.'
    ),
    oidc: t(
      'signups_oidc_desc',
      'Signing in through OIDC for the first time creates an account. The sign-up form is off.'
    ),
    public: t('signups_public_desc', 'Anyone who can open this site can create an account with the sign-up form.'),
    everyone: t(
      'signups_form_or_oidc_desc',
      'Anyone who can open this site can create an account, with the sign-up form or through OIDC.'
    ),
    custom: t('signups_custom_desc', 'A rule set in the PocketBase dashboard decides this.'),
  };

  const save = (value: Exclude<WhoCanSignUp, 'custom'>) => {
    setWhoCanSignUp(value)
      .then(() => refetch())
      .then(() => {
        showSaveSuccessNotification({
          title: t('settings', 'Settings'),
          message: t('signups_who_saved', 'Changed how people sign up and sign in'),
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

  const change = (value: string) => {
    const choice = value as Exclude<WhoCanSignUp, 'custom'>;
    if (choice !== 'oidc' || !passwordLogin) {
      save(choice);
      return;
    }
    openConfirmModal({
      title: t('signups_oidc_confirm_title', 'Turn off password login?'),
      confirmProps: { color: 'red' },
      children: (
        <Text size="sm">
          {t(
            'signups_oidc_confirm_desc',
            'Everyone but administrators will have to sign in through {{ name }}. They keep their account if {{ name }} has the same verified email address for them. Otherwise they get a new, empty one.',
            { name: provider?.displayName || provider?.name }
          )}
        </Text>
      ),
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => save(choice),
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
          value={(isChoice && who) || ''}
          onChange={change}
          data={[
            { value: 'administrators', label: t('signups_invitation_only', 'Invitation only') },
            { value: 'oidc', label: t('signups_oidc', 'OIDC only'), disabled: !provider },
            { value: 'public', label: t('signups_public', 'Sign-up form only') },
            { value: 'everyone', label: t('signups_form_or_oidc', 'Sign-up form or OIDC'), disabled: !provider },
          ]}
        />
        {userModel && !provider && !passwordLogin && (
          <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />}>
            <Stack gap="xs">
              <Text size="sm">{t('signups_oidc_off', 'OIDC is off too, so only administrators can sign in.')}</Text>
              <Button component={Link} to="/settings#oidc" size="xs" ml="auto">
                {t('signups_set_up_oidc', 'Set up OIDC')}
              </Button>
            </Stack>
          </Alert>
        )}
        {anyoneAtProvider && (
          <Alert
            color="orange"
            variant="light"
            icon={<IconAlertTriangle size={18} />}
            title={t('oidc_signups_anyone_title', 'Anyone who can sign in with {{ name }} can create an account', {
              name: provider.displayName || provider.name,
            })}
          >
            {t('oidc_signups_anyone_desc', 'To let in only some people, limit who can sign in at the provider.')}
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
              'signups_unverified_address_desc',
              'Whoever signs up with a traveler’s address before they do gets their trips, passports and files. Turn on Require Verified Email, or do not allow the sign-up form.'
            )}
          </Alert>
        )}
        {who && (
          <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />}>
            <Stack gap="xs">
              <Text size="sm">{descriptions[who]}</Text>
              {who === 'public' && provider && (
                <Text size="sm">
                  {t('signups_public_oidc', 'OIDC only signs in people who already have an account.')}
                </Text>
              )}
              {(!passwordLogin || who === 'oidc') && (
                <Text size="sm">
                  {passwordLogin
                    ? t('signups_password_on', 'People who have a password can still sign in with it.')
                    : t(
                        'signups_password_off',
                        'Password login is off. Administrators use “Administrator sign-in” on the sign-in page.'
                      )}
                </Text>
              )}
              {!isChoice && (
                <Text size="sm">
                  {t(
                    'signups_not_a_choice',
                    'This setup is none of the choices above. It stays as it is until you pick one, which also turns password login on or off.'
                  )}
                </Text>
              )}
              {!provider && passwordLogin && (
                <Button component={Link} to="/settings#oidc" size="xs" ml="auto">
                  {t('signups_set_up_oidc', 'Set up OIDC')}
                </Button>
              )}
            </Stack>
          </Alert>
        )}
      </Stack>
    </SettingCard>
  );
};
