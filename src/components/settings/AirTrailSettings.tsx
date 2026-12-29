import { Alert, Button, Group, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { IconDeviceFloppy, IconShieldLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { checkAirTrailServer, getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import { serverAddress } from '@src/lib/serverAddress.ts';

import type { AirTrailSettings } from '@src/types/airtrail.ts';

const settingsKey = 'airtrail';

type Checked = { ok: boolean; text: string };

/** The AirTrail server people can connect their account to. Empty keeps it off. */
export const AirTrailSettingsCard = () => {
  const { t } = useTranslation();
  const { data: settings, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: async () => (await getSettingsForKey<AirTrailSettings>(settingsKey)) || null,
  });
  const [url, setUrl] = useState('');
  const [internalUrl, setInternalUrl] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Checked>();

  useEffect(() => {
    if (!settings) return;
    setUrl(settings.url || '');
    setInternalUrl(settings.internalUrl || '');
  }, [settings]);

  const title = t('airtrail_title', 'AirTrail');
  const invalid = t(
    'airtrail_address_invalid',
    'Use an address such as https://flights.example.com, with nothing after it'
  );
  const urlError = !!url.trim() && !serverAddress(url);
  const internalError = !!internalUrl.trim() && !serverAddress(internalUrl);

  const check = async () => {
    setChecking(true);
    setChecked(undefined);
    try {
      const result = await checkAirTrailServer({
        url: serverAddress(url) || '',
        internalUrl: serverAddress(internalUrl) || '',
      });
      setChecked(
        result.reachable
          ? {
              ok: true,
              text: t('airtrail_connected_version', 'Connected to AirTrail {{version}}.', { version: result.version }),
            }
          : { ok: false, text: t('airtrail_unreachable', 'No AirTrail with API v1 answers at this address.') }
      );
    } catch (error) {
      console.log('Could not check the AirTrail server', error);
      setChecked({ ok: false, text: t('airtrail_check_failed', 'The connection could not be checked.') });
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    if (urlError || internalError || (!url.trim() && internalUrl.trim())) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setShowErrors(false);
    try {
      await setSettingsForKey(settingsKey, {
        url: serverAddress(url) || '',
        internalUrl: url.trim() ? serverAddress(internalUrl) || '' : '',
      });
      await refetch();
      showSaveSuccessNotification({
        title,
        message: t('places_explorer_saved', 'Saved. Users see the change the next time Surmai is opened.'),
      });
    } catch (error) {
      showErrorNotification({
        error,
        title,
        message: t('airtrail_save_failed', 'Could not save the AirTrail settings'),
      });
    } finally {
      setSaving(false);
    }
  };

  if (settings === undefined) return <Skeleton h={160} />;

  return (
    <SettingCard
      title={title}
      description={t(
        'airtrail_settings_desc',
        'Lets people connect their AirTrail account, to fill in a flight from their log, and to add a flight to it once it is flown. Leave the address empty to keep it off.'
      )}
      actions={
        <Button onClick={save} loading={saving} leftSection={<IconDeviceFloppy size={14} />}>
          {t('save', 'Save')}
        </Button>
      }
    >
      <Stack data-testid="airtrail-settings">
        <Group align="flex-start" gap="sm">
          <TextInput
            style={{ flex: '1 1 240px' }}
            label={t('airtrail_address', 'Address of AirTrail')}
            description={t('airtrail_address_desc', 'Where people open it')}
            placeholder="https://flights.example.com"
            value={url}
            onChange={(event) => {
              setChecked(undefined);
              setUrl(event.currentTarget.value);
            }}
            error={urlError && showErrors ? invalid : undefined}
          />
          <TextInput
            style={{ flex: '1 1 240px' }}
            label={t('airtrail_internal_address', 'Address for Surmai')}
            description={t('airtrail_internal_address_desc', 'Only if Surmai reaches it somewhere else')}
            placeholder="http://airtrail:3000"
            value={internalUrl}
            onChange={(event) => {
              setChecked(undefined);
              setInternalUrl(event.currentTarget.value);
            }}
            error={internalError && showErrors ? invalid : undefined}
          />
        </Group>
        <Group gap="sm">
          <Button
            size="compact-sm"
            variant="default"
            onClick={check}
            loading={checking}
            disabled={!url.trim() || urlError || internalError}
          >
            {t('airtrail_check', 'Check the connection')}
          </Button>
          <Text size="sm" c={checked?.ok ? 'teal' : 'red'} role="status">
            {checked?.text}
          </Text>
        </Group>
        <Alert variant="light" color="yellow" icon={<IconShieldLock />}>
          {t(
            'airtrail_privacy',
            'Each person connects with an API key of their own, made in AirTrail. The keys are kept in the database, and in its backups. Surmai sends a flight to AirTrail only when its traveler presses the button on it.'
          )}
        </Alert>
      </Stack>
    </SettingCard>
  );
};
