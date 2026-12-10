import { Alert, Button, Container, Paper, Text, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { FancyPasswordInput } from '@src/components/account/FancyPasswordInput.tsx';
import { createUserWithPassword, requestEmailVerification } from '@src/lib/api';

import type { UseFormReturnType } from '@mantine/form';
import type { SignUpForm } from '@src/types/auth.ts';

export const SignUp = () => {
  const [apiError, setApiError] = useState<string>();
  const [verificationSentTo, setVerificationSentTo] = useState<string>();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();

  const invitationCode = searchParams.get('code');
  const navigate = useNavigate();
  const { signupsEnabled, emailVerificationRequired } = useSurmaiContext();
  const [allowSignup, _] = useState(signupsEnabled || !!invitationCode);

  const createAccount = async (values: {
    email: string;
    fullName: string;
    password: string;
    confirmPassword?: string;
  }) => {
    const { email, password, fullName } = values;
    createUserWithPassword({
      invitationCode,
      email,
      name: fullName,
      password,
      passwordConfirm: password || '',
    })
      .then(async () => {
        // an invited account is verified already
        if (!emailVerificationRequired || invitationCode) {
          navigate('/login');
          return;
        }
        // if this fails, signing in offers to send the link again
        await requestEmailVerification(email).catch(() => {});
        setVerificationSentTo(email);
      })
      .catch((err) => {
        setApiError(err);
      });
  };

  const form = useForm<SignUpForm>({
    mode: 'uncontrolled',
    initialValues: {
      email: '',
      fullName: '',
      password: '',
    },

    validate: {
      email: (value) => (/^\S+@\S+$/.test(value) ? null : t('error_invalid_email', 'Invalid email address')),
    },
  });

  if (verificationSentTo) {
    return (
      <Container size={420} my={40}>
        <Paper withBorder shadow="md" p={30} mt={30} radius="md" bg="var(--mantine-primary-color-light)">
          <Text size="lg" ta="center" mt={5}>
            {t('check_your_email', 'Check your email')}
          </Text>
          <Text mt="md">
            {t('verification_sent', 'Open the link sent to {{ email }} to verify your address, then sign in.', {
              email: verificationSentTo,
            })}
          </Text>
          <Button fullWidth mt="xl" onClick={() => navigate('/login')}>
            {t('sign_in', 'Sign In')}
          </Button>
        </Paper>
      </Container>
    );
  }

  return (
    <>
      <Container size={420} my={40}>
        <Paper withBorder shadow="md" p={30} mt={30} radius="md" bg="var(--mantine-primary-color-light)">
          <Text size="lg" ta="center" mt={5}>
            {t('create_account', 'Create An Account')}
          </Text>

          {!allowSignup && (
            <Alert mt={'sm'} title={t('signups_disabled', 'Signups are disabled for this instance')}></Alert>
          )}

          {apiError && (
            <Alert
              withCloseButton
              closeButtonLabel={'Dismiss'}
              title={t('account_creation_failed', 'Unable to create an account')}
              onClose={() => setApiError(undefined)}
            >
              {apiError}
            </Alert>
          )}

          <form onSubmit={form.onSubmit((values) => createAccount(values))}>
            <TextInput
              label={t('name', 'Name')}
              placeholder={''}
              mt={'md'}
              required
              key={form.key('fullName')}
              {...form.getInputProps('fullName')}
            />
            <TextInput
              label={t('email', 'Email')}
              placeholder={'you@domain.com'}
              mt={'md'}
              required
              key={form.key('email')}
              {...form.getInputProps('email')}
            />

            {<FancyPasswordInput fieldName={'password'} form={form as UseFormReturnType<unknown>} />}

            <Button fullWidth mt="xl" type={'submit'} disabled={!allowSignup}>
              {t('create_account', 'Create An Account')}
            </Button>
          </form>
        </Paper>
      </Container>
    </>
  );
};
