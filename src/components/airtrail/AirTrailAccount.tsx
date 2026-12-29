import { Anchor, Button, Group, PasswordInput, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconInfoCircle, IconPlaneTilt } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { airTrailProblem } from '@src/components/airtrail/airTrailProblem.ts';
import { airTrailStatusKey, useAirTrail } from '@src/components/airtrail/useAirTrail.ts';
import { connectAirTrail, disconnectAirTrail } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

/** The user's own AirTrail account: connecting it with an API key, and letting it go. */
export const AirTrailAccount = () => {
  const { t } = useTranslation();
  const { airtrailEnabled, offline } = useSurmaiContext();
  const { status } = useAirTrail();
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const title = t('airtrail_title', 'AirTrail');

  const header = (
    <Group gap={6} wrap="nowrap">
      <IconPlaneTilt size={18} />
      <Title order={4}>{title}</Title>
      <Tooltip
        multiline
        w={300}
        withArrow
        label={t(
          'airtrail_manual_only',
          'Flights are not synced automatically. Surmai adds a flight to AirTrail only when you press "Add to AirTrail" on it, once it has landed.'
        )}
      >
        <IconInfoCircle size={16} aria-label={t('airtrail_how_it_works', 'How AirTrail is used')} />
      </Tooltip>
    </Group>
  );

  if (!airtrailEnabled) {
    return (
      <Stack gap="xs">
        {header}
        <Text size="sm" c="dimmed">
          {t(
            'airtrail_not_set_up',
            'AirTrail is not set up on this server. An administrator can turn it on in the site settings.'
          )}
        </Text>
      </Stack>
    );
  }

  const connect = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const answer = await connectAirTrail(key);
      if (answer.state !== 'ok') {
        setProblem(airTrailProblem(answer.state, t));
        return;
      }
      setKey('');
      queryClient.setQueryData(airTrailStatusKey, answer);
      showSaveSuccessNotification({
        title,
        message: t('airtrail_connected_as', 'Connected as {{name}}.', { name: answer.name }),
      });
    } catch (error) {
      showErrorNotification({ error, title, message: t('airtrail_connect_failed', 'Could not connect to AirTrail') });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      queryClient.setQueryData(airTrailStatusKey, await disconnectAirTrail());
    } catch (error) {
      showErrorNotification({
        error,
        title,
        message: t('airtrail_disconnect_failed', 'Could not disconnect AirTrail'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm" data-testid="airtrail-account">
      {header}
      {status?.connected ? (
        <Group justify="space-between" wrap="wrap">
          <Text size="sm">
            {t('airtrail_connected_as', 'Connected as {{name}}.', { name: status.name })}{' '}
            {status.server && (
              <Anchor href={status.server} target="_blank" rel="noopener noreferrer" size="sm">
                {t('airtrail_open', 'Open AirTrail')}
              </Anchor>
            )}
          </Text>
          <Button variant="default" size="compact-sm" onClick={disconnect} loading={busy} disabled={offline}>
            {t('airtrail_disconnect', 'Disconnect')}
          </Button>
        </Group>
      ) : (
        <>
          <Text size="sm" c="dimmed">
            {t(
              'airtrail_key_help',
              'Make an API key in AirTrail under Settings → Security, with flight.read.own, flight.create.own, reference_data.read and profile.read.'
            )}
          </Text>
          <Group align="flex-end" gap="sm">
            <PasswordInput
              style={{ flex: '1 1 260px' }}
              label={t('airtrail_api_key', 'API key')}
              value={key}
              autoComplete="off"
              onChange={(event) => {
                setProblem(undefined);
                setKey(event.currentTarget.value);
              }}
              error={problem}
            />
            <Button onClick={connect} loading={busy} disabled={!key.trim() || offline}>
              {t('airtrail_connect', 'Connect')}
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
};
