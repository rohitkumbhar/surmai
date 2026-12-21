import { Badge, Tooltip } from '@mantine/core';
import { IconCloudUpload } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/offline/Offline.module.css';
import { usePendingRecordIds } from '@src/lib/offline/outbox.ts';

/** Marks a record with changes that are on this device only. */
export const NotSyncedBadge = ({ tripId, recordId }: { tripId: string; recordId: string }) => {
  const { t } = useTranslation();
  const pending = usePendingRecordIds(tripId);

  if (!pending.has(recordId)) return null;

  return (
    <Tooltip
      label={t('not_synced_desc', 'Saved on this device. It is sent to your server once it can be reached.')}
      multiline
      w={240}
    >
      <Badge size="sm" variant="light" className={classes.notSynced} leftSection={<IconCloudUpload size={12} />}>
        {t('not_synced', 'Not synced')}
      </Badge>
    </Tooltip>
  );
};
