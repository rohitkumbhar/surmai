import { ActionIcon, Alert, Button, Group, SegmentedControl, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { IconDeviceFloppy, IconPlus, IconShieldLock, IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { checkImmichServer, getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import { serverAddress } from '@src/lib/serverAddress.ts';

import type { ImmichServer, ImmichSettings } from '@src/types/photos.ts';

const settingsKey = 'immich';
// The record of a setting has room for about as many
const MAX_SERVERS = 5;

type Row = ImmichServer & { id: number };
type Checked = { ok: boolean; text: string };

let rows = 0;
const newRow = (server: Partial<ImmichServer> = {}): Row => ({
  id: rows++,
  url: server.url || '',
  internalUrl: server.internalUrl || '',
});

const ServerFields = ({
  row,
  showErrors,
  onChange,
  onRemove,
}: {
  row: Row;
  showErrors: boolean;
  onChange: (row: Row) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Checked>();
  const invalid = t(
    'immich_address_invalid',
    'Use an address such as https://photos.example.com, with nothing after it'
  );
  const urlError = !serverAddress(row.url);
  const internalError = !!row.internalUrl.trim() && !serverAddress(row.internalUrl);

  const change = (values: Partial<ImmichServer>) => {
    setChecked(undefined);
    onChange({ ...row, ...values });
  };

  const check = async () => {
    setChecking(true);
    setChecked(undefined);
    try {
      const result = await checkImmichServer({
        url: serverAddress(row.url) || '',
        internalUrl: serverAddress(row.internalUrl) || '',
      });
      if (!result.reachable) {
        setChecked({ ok: false, text: t('immich_unreachable', 'No Immich server answers at this address.') });
      } else if (!result.supported) {
        setChecked({
          ok: false,
          text: t('immich_too_old', 'This is Immich {{version}}. Surmai needs 3.2 or newer.', {
            version: result.version,
          }),
        });
      } else {
        setChecked({
          ok: true,
          text: t('immich_connected', 'Connected to Immich {{version}}.', { version: result.version }),
        });
      }
    } catch (error) {
      console.log('Could not check the Immich server', error);
      setChecked({ ok: false, text: t('immich_check_failed', 'The connection could not be checked.') });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Stack gap="xs" component="fieldset" m={0} p="sm" bd="1px solid var(--surmai-border)" bdrs="md">
      <Group align="flex-start" gap="sm">
        <TextInput
          style={{ flex: '1 1 240px' }}
          label={t('immich_address', 'Address in the links')}
          description={t('immich_address_desc', 'What people see when they share an album')}
          placeholder="https://photos.example.com"
          required
          value={row.url}
          onChange={(event) => change({ url: event.currentTarget.value })}
          error={urlError && showErrors ? invalid : undefined}
        />
        <TextInput
          style={{ flex: '1 1 240px' }}
          label={t('immich_internal_address', 'Address for Surmai')}
          description={t('immich_internal_address_desc', 'Only if Surmai reaches it somewhere else')}
          placeholder="http://immich-server:2283"
          value={row.internalUrl}
          onChange={(event) => change({ internalUrl: event.currentTarget.value })}
          error={internalError && showErrors ? invalid : undefined}
        />
      </Group>
      <Group justify="space-between" wrap="nowrap">
        <Group gap="sm">
          <Button
            size="compact-sm"
            variant="default"
            onClick={check}
            loading={checking}
            disabled={urlError || internalError}
          >
            {t('immich_check', 'Check the connection')}
          </Button>
          <Text size="sm" c={checked?.ok ? 'teal' : 'red'} role="status">
            {checked?.text}
          </Text>
        </Group>
        <ActionIcon
          variant="subtle"
          color="red"
          onClick={onRemove}
          aria-label={t('immich_remove_server', 'Remove server {{address}}', { address: row.url })}
        >
          <IconTrash size={16} />
        </ActionIcon>
      </Group>
    </Stack>
  );
};

/** Which Immich servers albums on trips may come from. */
export const ImmichSettingsCard = () => {
  const { t } = useTranslation();
  const { data: settings, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: async () => (await getSettingsForKey<ImmichSettings>(settingsKey)) || null,
  });
  const [mode, setMode] = useState<ImmichSettings['mode']>('off');
  const [servers, setServers] = useState<Row[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setMode(settings.mode === 'listed' ? 'listed' : 'off');
    setServers((settings.servers || []).map(newRow));
  }, [settings]);

  const title = t('photos_from_immich', 'Photos from Immich');
  const listed = mode === 'listed';
  const noServer = listed && servers.length === 0;

  const save = async () => {
    // One that was never filled in is no reason to stop
    const filled = servers.filter((row) => row.url.trim() || row.internalUrl.trim());
    const invalid = filled.some(
      (row) => !serverAddress(row.url) || (row.internalUrl.trim() && !serverAddress(row.internalUrl))
    );
    if (listed && (invalid || filled.length === 0)) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setShowErrors(false);
    try {
      await setSettingsForKey(settingsKey, {
        mode,
        servers: filled
          .map((row) => ({ url: serverAddress(row.url), internalUrl: serverAddress(row.internalUrl) || '' }))
          .filter((row) => row.url),
      });
      await refetch();
      showSaveSuccessNotification({
        title,
        message: t('places_explorer_saved', 'Saved. Users see the change the next time Surmai is opened.'),
      });
    } catch (error) {
      showErrorNotification({ error, title, message: t('immich_save_failed', 'Could not save the photo settings') });
    } finally {
      setSaving(false);
    }
  };

  if (settings === undefined) return <Skeleton h={160} />;

  return (
    <SettingCard
      title={title}
      description={t(
        'photos_from_immich_desc',
        'Lets people add an album to a trip by pasting its shared link. Its photos show on the days they were taken.'
      )}
      actions={
        <Button onClick={save} loading={saving} leftSection={<IconDeviceFloppy size={14} />}>
          {t('save', 'Save')}
        </Button>
      }
    >
      <Stack data-testid="immich-settings">
        <SegmentedControl
          aria-label={t('immich_which_servers', 'Which Immich servers')}
          value={mode}
          onChange={(value) => {
            setMode(value as ImmichSettings['mode']);
            if (value === 'listed' && servers.length === 0) setServers([newRow()]);
          }}
          data={[
            { value: 'off', label: t('immich_off', 'Off') },
            { value: 'listed', label: t('immich_listed', 'Only these servers') },
          ]}
          style={{ alignSelf: 'flex-start' }}
        />
        {listed && (
          <>
            {servers.map((row) => (
              <ServerFields
                key={row.id}
                row={row}
                showErrors={showErrors}
                onChange={(changed) => setServers(servers.map((other) => (other.id === row.id ? changed : other)))}
                onRemove={() => setServers(servers.filter((other) => other.id !== row.id))}
              />
            ))}
            {noServer && showErrors && (
              <Text size="sm" c="red" role="alert">
                {t('immich_no_server', 'Add a server first, or choose Off.')}
              </Text>
            )}
            {servers.length < MAX_SERVERS && (
              <Button
                variant="subtle"
                size="compact-sm"
                leftSection={<IconPlus size={14} />}
                onClick={() => setServers([...servers, newRow()])}
                style={{ alignSelf: 'flex-start' }}
              >
                {t('immich_add_server', 'Add server')}
              </Button>
            )}
            <Alert variant="light" color="yellow" icon={<IconShieldLock />}>
              {t(
                'immich_privacy',
                'Pictures pass through this server and are not kept on it. Everyone who can open a trip sees the photos of its albums. The links are kept in the database, and in its backups.'
              )}
            </Alert>
          </>
        )}
      </Stack>
    </SettingCard>
  );
};
