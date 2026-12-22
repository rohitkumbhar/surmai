import { Group, Text } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck, IconWifiOff } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/offline/Offline.module.css';
import { canSaveFiles, useSavedTrip } from '@src/lib/offline/savedData.ts';

/**
 * Says whether the trip on screen is live, saved, or neither. `inline` is the
 * one-line status in the trip band (nothing while offline); `banner` is only
 * the offline banner. Without either it is both.
 */
export const TripOfflineStatus = ({
  tripId,
  inline,
  banner,
}: {
  tripId: string;
  inline?: boolean;
  banner?: boolean;
}) => {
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
    if (inline) return null;
    return (
      <div className={classes.banner} role="status">
        <div className={classes.bannerIcon}>
          <IconWifiOff size={17} />
        </div>
        <div>
          <Text span size="sm" className={classes.bannerTitle}>
            {t('offline', 'Offline')}
          </Text>
          <Text size="sm">
            {saved
              ? t(
                  'offline_showing_saved_editable',
                  'Showing the copy saved {{age}}. Changes you make are kept on this device and sent when you reconnect.',
                  { age }
                )
              : t('offline_not_saved', 'This trip is not saved on this device.')}
          </Text>
          {missing > 0 && (
            <Text size="xs" c="dimmed">
              {missingText}
            </Text>
          )}
        </div>
      </div>
    );
  }

  if (banner) return null;

  // The line keeps its height before the first save, so that nothing moves
  // under the pointer when it appears
  return (
    <Group
      gap={6}
      mb={inline ? 0 : 'xs'}
      mih={inline ? 18 : 20}
      justify={inline ? 'flex-start' : 'flex-end'}
      wrap="nowrap"
    >
      {saved && missing === 0 && !needsHttps && <IconCircleCheck size={14} color="var(--mantine-color-green-6)" style={{ flex: 'none' }} />}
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
