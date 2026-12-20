import { Alert, Group, Text } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck, IconWifiOff } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { canSaveFiles, useSavedTrip } from '@src/lib/offline/savedData.ts';

/** Says whether the trip on screen is live, saved, or neither. */
export const TripOfflineStatus = ({ tripId }: { tripId: string }) => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();
  const saved = useSavedTrip(tripId);

  const age = saved ? dayjs(saved.savedAt).fromNow() : '';
  const missing = saved?.missingFiles || 0;
  const needsHttps = !canSaveFiles();
  const missingText = needsHttps
    ? t('offline_files_need_https', 'Documents are not saved on this device: browsers only allow it over HTTPS.')
    : t('offline_missing_files', 'Documents not downloaded: {{missing}}', { missing });

  if (offline) {
    return (
      <Alert variant="light" color="orange" icon={<IconWifiOff />} mb="sm" title={t('offline', 'Offline')}>
        {saved
          ? t(
              'offline_showing_saved_editable',
              'Showing the copy saved {{age}}. Changes you make are kept on this device and sent when you reconnect.',
              { age }
            )
          : t('offline_not_saved', 'This trip is not saved on this device.')}
        {missing > 0 && <Text size="sm">{missingText}</Text>}
      </Alert>
    );
  }

  // The line keeps its height before the first save, so that nothing moves
  // under the pointer when it appears
  return (
    <Group gap={6} mb="xs" mih={20} justify="flex-end">
      {saved && missing === 0 && !needsHttps && <IconCircleCheck size={14} color="var(--mantine-color-green-6)" />}
      {saved && (missing > 0 || needsHttps) && <IconAlertTriangle size={14} color="var(--mantine-color-orange-6)" />}
      {saved && (
        <Text size="xs" c="dimmed">
          {needsHttps
            ? t('offline_saved_needs_https', 'Saved {{age}}. Documents, and opening Surmai offline, need HTTPS.', {
                age,
              })
            : missing > 0
              ? missingText
              : t('offline_saved_status', 'Available offline, saved {{age}}', { age })}
        </Text>
      )}
    </Group>
  );
};
