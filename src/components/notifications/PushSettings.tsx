import { Button, Checkbox, Group, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { useNeedsServer } from '@src/components/offline/useNeedsServer.ts';
import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getPushState, PUSH_GROUPS, testPushDevice } from '@src/lib/api';
import { showErrorNotification, showInfoNotification } from '@src/lib/notifications.tsx';
import {
  changePush,
  currentSubscription,
  PushDeniedError,
  PushUnavailableError,
  pushSupport,
  turnOffPush,
  turnOnPush,
} from '@src/lib/pushDevice.ts';

import type { PushDevice, PushGroup } from '@src/lib/api';

const queryKey = ['pushDevice'];

/** Turns notifications on for the device in hand, and picks what they are about. */
export const PushSettings = () => {
  const { t } = useTranslation();
  const { pushNotificationsEnabled } = useSurmaiContext();
  const { user } = useCurrentUser();
  const { offline, reason } = useNeedsServer();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const support = pushSupport();

  const { data, isError } = useQuery({
    queryKey,
    queryFn: async () => {
      const [state, subscription] = await Promise.all([getPushState(), currentSubscription()]);
      return {
        publicKey: state.publicKey,
        flights: !!state.flights,
        device: state.devices.find((device) => device.endpoint === subscription?.endpoint) || null,
      };
    },
    enabled: !!pushNotificationsEnabled && support === 'ready' && !offline,
  });

  // The administrator has not turned this on, so there is nothing to choose
  if (!pushNotificationsEnabled || !user) return null;

  const title = t('push_title', 'Notifications on this device');
  const groupLabels: Record<PushGroup, string> = {
    flights: t('push_group_flights', 'Your flights: gate, delays, cancellations and baggage claim'),
    invitations: t('push_group_invitations', 'Invitations and answers to them'),
    imports: t('push_group_imports', 'Bookings imported from email'),
    announcements: t('push_group_announcements', 'Announcements from the people who run this site'),
  };
  const device = data?.device;
  const denied = support === 'ready' && Notification.permission === 'denied';

  const run = async (action: () => Promise<PushDevice | null>) => {
    setBusy(true);
    try {
      const changed = await action();
      queryClient.setQueryData(queryKey, data && { ...data, device: changed });
    } catch (error) {
      queryClient.setQueryData(queryKey, data);
      showErrorNotification({
        error,
        title,
        message:
          error instanceof PushDeniedError
            ? t('push_not_allowed', 'Your browser did not allow notifications.')
            : error instanceof PushUnavailableError
              ? t('push_not_ready', 'The app is still getting ready on this device. Reload it, then try again.')
              : t('push_change_failed', 'This could not be changed. Try again later.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) =>
    run(async () => {
      if (on) return turnOnPush(user.id, data!.publicKey);
      await turnOffPush();
      return null;
    });

  const choose = (group: PushGroup, wanted: boolean) => {
    const muted = PUSH_GROUPS.filter((each) => (each === group ? !wanted : device!.muted.includes(each)));
    // Ticked at once, and put back if it could not be saved
    queryClient.setQueryData(queryKey, { ...data, device: { ...device, muted } });
    return run(() => changePush(user.id, data!.publicKey, muted));
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      await testPushDevice(device!.endpoint);
      showInfoNotification({
        title,
        message: t(
          'push_test_sent',
          'Sent. If nothing shows up, check that your device allows notifications from this browser or app.'
        ),
      });
    } catch (error) {
      showErrorNotification({ error, title, message: t('push_test_failed', 'The test could not be sent.') });
      await queryClient.invalidateQueries({ queryKey });
    } finally {
      setBusy(false);
    }
  };

  const obstacle =
    support === 'install'
      ? t(
          'push_install',
          'On an iPhone or iPad, add Surmai to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and come back to this page.'
        )
      : support === 'insecure'
        ? t(
            'push_insecure',
            'Browsers only allow notifications for a site with HTTPS, which this address does not have.'
          )
        : support === 'unsupported'
          ? t('push_unsupported', 'This browser does not support notifications.')
          : denied
            ? t(
                'push_denied',
                'Notifications from this site are blocked. Allow them in the settings of your browser or device, then come back.'
              )
            : offline
              ? reason
              : isError
                ? t('push_unavailable', 'Could not check the notifications of this device. Try again later.')
                : undefined;

  return (
    <SettingCard
      title={title}
      description={
        obstacle ||
        t('push_desc', 'Get them when Surmai is closed, too. Turn this on for each phone or computer you want them on.')
      }
      toggle={{
        checked: !!device,
        disabled: !!obstacle || !data || busy,
        onChange: (event) => void toggle(event.currentTarget.checked),
      }}
      expanded={!!device && !obstacle}
    >
      <Stack gap="sm">
        <Text size="sm" fw={600} id="push-groups">
          {t('push_groups', 'Tell me about')}
        </Text>
        <Stack gap="xs" role="group" aria-labelledby="push-groups">
          {PUSH_GROUPS.filter((group) => group !== 'flights' || data?.flights).map((group) => (
            <Checkbox
              key={group}
              label={groupLabels[group]}
              checked={!device?.muted.includes(group)}
              disabled={busy}
              // Saved as it is ticked
              data-saves-itself
              onChange={(event) => void choose(group, event.currentTarget.checked)}
            />
          ))}
        </Stack>
        <Group>
          <Button variant="default" size="compact-md" onClick={sendTest} loading={busy}>
            {t('push_test', 'Send a test')}
          </Button>
        </Group>
      </Stack>
    </SettingCard>
  );
};
