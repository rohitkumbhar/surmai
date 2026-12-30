import {
  Alert,
  Anchor,
  Button,
  Container,
  Divider,
  Modal,
  Notification,
  PasswordInput,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { IconBrandApple, IconBrandFacebook, IconBrandGithub, IconBrandGoogle } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { AuthCard } from '@src/components/account/AuthCard.tsx';
import {
  authWithUsernameAndPassword,
  listAuthMethods,
  requestEmailVerification,
  sendResetPasswordRequest,
  signInAsAdministrator,
  startOAuthFlow,
} from '@src/lib/api';
import { useDefaultPageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { showErrorNotification, showInfoNotification } from '@src/lib/notifications.tsx';

const oauthIcons: { [key: string]: React.ReactNode } = {
  google: <IconBrandGoogle size={16} stroke={1} />,
  facebook: <IconBrandFacebook size={16} stroke={1} />,
  github: <IconBrandGithub size={16} stroke={1} />,
  apple: <IconBrandApple size={16} stroke={1} />,
};

export const SignIn = () => {
  useDefaultPageTitle();
  const { signupsEnabled, isMobile, demoMode } = useSurmaiContext();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [apiError, setApiError] = useState<string>();
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();
  const [resetEmailAddress, setResetEmailAddress] = useState<string | undefined>();
  const [oauthInfo, setOAuthInfo] = useState<Array<{ name: string; displayName: string }> | undefined>();
  const [passwordLoginEnabled, setPasswordLoginEnabled] = useState<boolean>();
  // Administrators always sign in with a password, also when nobody else does
  const [administratorForm, setAdministratorForm] = useState(false);
  const [forgotPasswordFormOpened, { open: openForgotPasswordForm, close: closeForgotPasswordForm }] =
    useDisclosure(false);

  const signInWithEmailAndPassword = (values: { email: string; password: string }) => {
    const signIn = administratorForm ? signInAsAdministrator : authWithUsernameAndPassword;
    signIn({
      email: values.email,
      password: values.password,
    })
      .then(() => {
        setApiError(undefined);
        navigate('/');
      })
      .catch((err) => {
        // 403 means the password was right but the account may not sign in yet
        const unverified = err.status === 403 && !administratorForm;
        setUnverifiedEmail(unverified ? values.email : undefined);
        setApiError(unverified ? undefined : err.message);
      });
  };

  const signInWithProvider = ({ name, displayName }: { name: string; displayName: string }) => {
    setApiError(undefined);
    startOAuthFlow(name)
      .then(() => navigate('/'))
      .catch((err) => {
        const { message, data } = err.response || {};
        // There is no account to sign in to, and the signup rule does not let OIDC make one
        const refused = message === 'Failed to create record.' && !Object.keys(data || {}).length;
        if (err.status === 403 || refused) {
          setApiError(
            signupsEnabled
              ? t(
                  'oidc_create_account_first',
                  'There is no account for you here yet. Create one first, with the same email address.'
                )
              : t(
                  'oidc_no_account',
                  'There is no account for you here yet. Ask an administrator of this server to invite you.'
                )
          );
        } else if (err.response?.data?.email?.code === 'validation_required') {
          setApiError(
            t(
              'oidc_email_not_verified',
              '{{ name }} has not verified your email address, so no account could be created.',
              {
                name: displayName,
              }
            )
          );
        } else {
          setApiError(
            t('oidc_failed', 'Signing in with {{ name }} did not work. Please try again.', { name: displayName })
          );
        }
      });
  };

  const resendVerification = (email: string) => {
    requestEmailVerification(email)
      .then(() => {
        showInfoNotification({
          title: t('verify_your_email', 'Verify your email'),
          message: t('verification_resent', 'A verification link has been sent to {{ email }}.', { email }),
        });
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title: t('verify_your_email', 'Verify your email'),
          message: t('verification_not_sent', 'The verification email could not be sent.'),
        });
      });
  };

  useEffect(() => {
    listAuthMethods().then((result) => {
      setPasswordLoginEnabled(result.password.enabled);
      if (result.oauth2.enabled && result.oauth2.providers.length > 0) {
        setOAuthInfo(result.oauth2.providers);
      }
    });
  }, []);

  const form = useForm({
    mode: 'uncontrolled',
    initialValues: {
      email: '',
      password: '',
    },
    validate: {
      email: (value) => {
        return /^\S+@\S+$/.test(value) ? null : t('error_invalid_email', 'Invalid email address');
      },
    },
  });

  return (
    <div>
      <Modal
        opened={forgotPasswordFormOpened}
        fullScreen={isMobile}
        size="lg"
        title={t('reset_password', 'Reset Password')}
        onClose={() => {
          closeForgotPasswordForm();
        }}
      >
        <Container>
          <Text>
            {t(
              'reset_password_action_description',
              'Enter the email address associated with your account. If an account exists, password reset instructions will be emailed to this address.'
            )}
          </Text>

          <TextInput
            name={'resetEmailAddress'}
            label={t('reset_email_address', 'Email Address')}
            data-testid={'resetEmailAddress'}
            placeholder="you@domain.com"
            mt={'md'}
            onChange={(event) => setResetEmailAddress(event.target.value)}
            required
          />

          <Button
            fullWidth
            mt="xl"
            type={'button'}
            name={'sendResetInstructions'}
            disabled={!resetEmailAddress}
            onClick={() => {
              if (resetEmailAddress) {
                const validEmail = /^\S+@\S+$/.test(resetEmailAddress);
                if (validEmail) {
                  sendResetPasswordRequest(resetEmailAddress)
                    .then(() => {
                      closeForgotPasswordForm();
                      return showInfoNotification({
                        title: t('reset_password', 'Reset Password'),
                        message: t('reset_request_submitted', 'Your password reset request has been submitted.'),
                      });
                    })
                    .catch((error) => {
                      showErrorNotification({
                        error,
                        title: t('reset_password', 'Reset Password'),
                        message: t(
                          'reset_request_not_submitted',
                          'Your password reset request could not be submitted.'
                        ),
                      });
                    });
                }
              }
            }}
          >
            {t('send_reset_inst', 'Reset Password')}
          </Button>
        </Container>
      </Modal>
      <AuthCard title={t('welcome_to_surmai', 'Welcome to Surmai')}>
        {apiError && (
          <Notification
            withBorder
            color="red"
            title={t('unable_to_sign_in', 'Unable to sign in')}
            onClose={() => setApiError(undefined)}
          >
            {apiError}
          </Notification>
        )}
        {unverifiedEmail && (
          <Alert mt="sm" title={t('verify_your_email', 'Verify your email')}>
            <Text size="sm">
              {t('email_not_verified', 'This account can sign in once its email address has been verified.')}
            </Text>
            <Button mt="sm" size="xs" onClick={() => resendVerification(unverifiedEmail)}>
              {t('send_verification_email', 'Send verification email')}
            </Button>
          </Alert>
        )}
        <Stack align={'top'} justify={'center'} mt={'sm'}>
          {/*
              <Text>{t('or_use_email_login', 'Or continue with email')}</Text>
*/}
          {(passwordLoginEnabled || administratorForm) && (
            <form onSubmit={form.onSubmit((values) => signInWithEmailAndPassword(values))}>
              <TextInput
                name={'email'}
                label={t('email_address', 'Email Address')}
                data-testid={'email'}
                placeholder="you@domain.com"
                mt={'md'}
                required
                key={form.key('email')}
                {...form.getInputProps('email')}
              />

              <PasswordInput
                name={'password'}
                label={t('password', 'Password')}
                required
                mt="md"
                key={form.key('password')}
                {...form.getInputProps('password')}
              />
              {passwordLoginEnabled && (
                <Anchor
                  size="sm"
                  mih={24}
                  component="button"
                  type="button"
                  onClick={() => {
                    openForgotPasswordForm();
                  }}
                >
                  <Text span size="sm" fw={600}>
                    {t('forgot_password', 'Forgot Password')}
                  </Text>
                </Anchor>
              )}

              <Button fullWidth mt="xl" type={'submit'} name={'loginBtn'}>
                {t('sign_in', 'Sign In')}
              </Button>

              {passwordLoginEnabled && signupsEnabled && (
                <Text c="dimmed" size="sm" ta="center" mt={25}>
                  {t('no_account', 'Do not have an account yet?')}{' '}
                  <Anchor
                    size="sm"
                    mih={24}
                    component="button"
                    type="button"
                    onClick={() => {
                      navigate('/register');
                    }}
                  >
                    <Text span size="sm" fw={600}>
                      {t('create_account', 'Create An Account')}
                    </Text>
                  </Anchor>
                </Text>
              )}

              {demoMode && (
                <Stack mt={'md'} gap={0}>
                  <Alert>
                    <Text size={'sm'}>{t('demo_user', 'Demo User: {{email}}', { email: 'demo@surmai.app' })}</Text>
                    <Text size={'sm'}>
                      {t('demo_password', 'Demo Password: {{password}}', { password: 'vi#c8Euuf16idhbG' })}
                    </Text>
                  </Alert>
                </Stack>
              )}
            </form>
          )}
          {oauthInfo && (
            <Divider
              size={'sm'}
              label={t('sign_in_with_provides', 'Alternate Auth Providers')}
              orientation={'horizontal'}
              mt={'md'}
            />
          )}
          {oauthInfo &&
            oauthInfo.map((oa) => {
              return (
                <Button
                  key={oa.name}
                  fullWidth={true}
                  justify={'flex-start'}
                  leftSection={oauthIcons[oa.name]}
                  onClick={() => signInWithProvider(oa)}
                >
                  {t('sign_in_with', 'Sign In With {{ name }}', { name: oa.displayName })}
                </Button>
              );
            })}
          {passwordLoginEnabled === false && !administratorForm && (
            <Anchor size="sm" mih={24} component="button" type="button" onClick={() => setAdministratorForm(true)}>
              {t('administrator_sign_in', 'Administrator sign-in')}
            </Anchor>
          )}
        </Stack>
      </AuthCard>
    </div>
  );
};
