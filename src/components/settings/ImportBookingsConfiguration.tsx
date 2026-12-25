import { Alert, Anchor, Button, Grid, NumberInput, PasswordInput, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { IconDeviceFloppy, IconShieldCheck, IconSparkles } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSettingsForKey, setSettingsForKey, testImapConnectivity, triggerImportBookingsJob } from '@src/lib/api';
import { useAiProviderReady } from '@src/lib/hooks/useAiProviderReady.ts';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

export type ImportBookingsConfiguration = {
  enabled?: boolean;
  imapHost?: string;
  imapPort?: number;
  imapUser?: string;
  imapPassword?: string;
  filterEmailAddress?: string;
};

const settingsKey = 'email_sync_config';

export const ImportBookingsConfiguration = () => {
  const { t } = useTranslation();

  const { data: emailSyncConfig, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: () => getSettingsForKey<ImportBookingsConfiguration>(settingsKey),
  });

  // The model reads the emails, so without it there is nothing to turn on
  const { ready: aiReady, isPending: aiPending } = useAiProviderReady();

  const [opened, { open: openForm, close: closeForm }] = useDisclosure(emailSyncConfig?.enabled);

  const form = useForm<ImportBookingsConfiguration>({
    mode: 'uncontrolled',
    initialValues: {
      enabled: !!emailSyncConfig?.enabled,
      imapHost: emailSyncConfig?.imapHost,
      imapPort: emailSyncConfig?.imapPort,
      imapUser: emailSyncConfig?.imapUser,
      imapPassword: emailSyncConfig?.imapPassword,
      filterEmailAddress: emailSyncConfig?.filterEmailAddress,
    },
  });

  useEffect(() => {
    if (!emailSyncConfig) {
      return;
    }

    // Fill the form in whether or not the import is enabled: the values are
    // still stored, and saving a form that was never filled in would write
    // blanks over them.
    form.setValues({
      enabled: !!emailSyncConfig.enabled,
      imapHost: emailSyncConfig.imapHost,
      imapPort: emailSyncConfig.imapPort,
      imapUser: emailSyncConfig.imapUser,
      imapPassword: emailSyncConfig.imapPassword,
      filterEmailAddress: emailSyncConfig.filterEmailAddress,
    });

    if (emailSyncConfig.enabled) {
      openForm();
    } else {
      closeForm();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailSyncConfig, openForm, closeForm]);

  form.watch('enabled', ({ value }) => {
    if (value) {
      openForm();
    } else {
      closeForm();
    }
  });

  const handleSubmission = async (values: ImportBookingsConfiguration) => {
    const payload = {
      enabled: values.enabled,
      imapHost: values.imapHost,
      imapPort: values.imapPort,
      imapUser: values.imapUser,
      imapPassword: values.imapPassword,
      filterEmailAddress: values.filterEmailAddress,
    };

    setSettingsForKey(settingsKey, payload)
      .then(() => {
        showSaveSuccessNotification({
          title: t('success', 'Success'),
          message: t('email_sync_config_saved', 'Email integration settings saved'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('email_sync_config_failed', 'Error occurred while saving email integration settings'),
          error,
        });
      });
  };

  return (
    <form onSubmit={form.onSubmit(handleSubmission)}>
      {!aiPending && !aiReady && (
        <Alert
          color="orange"
          variant="light"
          mb="md"
          icon={<IconSparkles size={18} />}
          title={
            emailSyncConfig?.enabled
              ? t('email_import_paused', 'Email import is paused')
              : t('email_import_needs_ai', 'Set up the AI provider first')
          }
        >
          {t(
            'email_import_needs_ai_desc',
            'The AI provider reads the emails, so it has to be on, with an endpoint and a model. Until then no email is read or imported.'
          )}{' '}
          <Anchor component={Link} to="/settings#assistant" size="sm">
            {t('email_import_open_ai', 'Open the AI provider')}
          </Anchor>
        </Alert>
      )}
      <SettingCard
        title={t('enable_import_bookings', 'Import Bookings From Email')}
        description={
          <>
            {t(
              'enable_email_sync_description',
              'Configure the server and credentials of the monitored email address to import bookings. Once configured, Surmai will check unread emails every 15 minutes.'
            )}{' '}
            <Anchor component={Link} to="/settings/assistant-test" size="sm">
              {t('assistant_test_link', 'Test the assistant with an email, without importing anything')}
            </Anchor>
          </>
        }
        toggleKey={form.key('enabled')}
        toggle={{
          ...form.getInputProps('enabled', { type: 'checkbox' }),
          // One that is already on can still be turned off
          disabled: !aiReady && !opened,
        }}
        expanded={opened}
        actions={
          <>
            <Button
              variant={'outline'}
              disabled={!aiReady || !emailSyncConfig?.enabled}
              onClick={() => {
                triggerImportBookingsJob()
                  .then(() => {
                    showSaveSuccessNotification({
                      title: t('success', 'Success'),
                      message: t('triggered_email_sync_job', `Started an email sync request`),
                    });
                  })
                  .catch((error) => {
                    showErrorNotification({
                      error,
                      title: t('failed', 'Failed'),
                      message: t('connection_failed', 'Connection failed'),
                    });
                  });
              }}
            >
              {t('trigger_import_bookings_job', 'Import Bookings')}
            </Button>
            <Button
              variant={'outline'}
              onClick={() => {
                testImapConnectivity()
                  .then((unreadEmailCount) => {
                    showSaveSuccessNotification({
                      title: t('success', 'Success'),
                      message: t(
                        'connection_successful',
                        `Connection successful. Unread email count: {{ unreadEmailCount }}`,
                        { unreadEmailCount: unreadEmailCount }
                      ),
                    });
                  })
                  .catch((error) => {
                    showErrorNotification({
                      error,
                      title: t('failed', 'Failed'),
                      message: t('connection_failed', 'Connection failed'),
                    });
                  });
              }}
            >
              {t('test_imap_connection', 'Test Connection')}
            </Button>
            <Button type={'submit'} w={'min-content'} leftSection={<IconDeviceFloppy size={14} />}>
              {t('save', 'Save')}
            </Button>
          </>
        }
      >
        <Alert
          variant="light"
          mb="md"
          icon={<IconShieldCheck size={18} />}
          title={t('email_import_sender_title', 'Your mail server has to check who sent an email')}
        >
          {t(
            'email_import_sender_desc',
            'Surmai adds the bookings to the trips of the user whose address is in the From line, and does not check that they really sent the email. Use a mailbox that rejects emails that fail DMARC (SPF and DKIM), or moves them out of the inbox. Otherwise anyone who knows its address can add bookings to someone’s trip.'
          )}
        </Alert>
        <Grid>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              required={true}
              key={form.key('imapHost')}
              {...form.getInputProps('imapHost')}
              label={t('imap_host', 'IMAP Host')}
              description={t('imap_host_desc', 'FQDN of your IMAP server')}
              placeholder="imap.example.com"
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 3 }}>
            <NumberInput
              required={true}
              key={form.key('imapPort')}
              {...form.getInputProps('imapPort')}
              label={t('imap_port', 'Port')}
              description={t('imap_port_desc', 'Port for the IMAP server')}
              placeholder="993"
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              required={true}
              key={form.key('imapUser')}
              {...form.getInputProps('imapUser')}
              label={t('imap_username', 'Username')}
              description={t('imap_user_desc', 'Username for the account')}
              placeholder="user@example.com"
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <PasswordInput
              required={true}
              key={form.key('imapPassword')}
              {...form.getInputProps('imapPassword')}
              label={t('imap_password', 'Password')}
              description={t('imap_password_desc', 'Password for the user')}
              placeholder="••••••••"
            />
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <TextInput
              key={form.key('filterEmailAddress')}
              {...form.getInputProps('filterEmailAddress')}
              label={t('recipient_email_address', 'Recipient Email Address')}
              description={t('recipient_email_address_desc', 'Import bookings sent to this email address only.')}
              placeholder="user@example.com"
            />
          </Grid.Col>
        </Grid>
      </SettingCard>
    </form>
  );
};
