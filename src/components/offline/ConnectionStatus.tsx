import { Badge, Group, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertTriangle, IconCloudUpload, IconRefresh, IconWifiOff } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { ConflictsModal } from '@src/components/offline/ConflictsModal.tsx';
import { useOutbox } from '@src/lib/offline/outbox.ts';
import { syncChanges, useSyncState } from '@src/lib/offline/upload.ts';

/** Says whether the server can be reached, and what is waiting to be sent to it. */
export const ConnectionStatus = () => {
  const { offline } = useSurmaiContext();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { outbox, conflicts } = useOutbox();
  const { syncing, needsSignIn, error } = useSyncState();
  const [conflictsOpened, { open: openConflicts, close: closeConflicts }] = useDisclosure(false);

  const count = outbox.length;
  const waiting = t('offline_changes_waiting', '{{count}} changes waiting', { count });

  let status = null;
  if (offline) {
    status = (
      <Tooltip label={t('offline_status_desc', 'The server cannot be reached. Showing data saved on this device.')}>
        <Badge color="orange" variant="filled" size="lg" leftSection={<IconWifiOff size={14} />} role="status">
          {count > 0 ? `${t('offline', 'Offline')} · ${waiting}` : t('offline', 'Offline')}
        </Badge>
      </Tooltip>
    );
  } else if (syncing) {
    status = (
      <Badge color="blue" variant="light" size="lg" leftSection={<IconRefresh size={14} />} role="status">
        {t('offline_syncing', 'Syncing')}
      </Badge>
    );
  } else if (count > 0 && needsSignIn) {
    status = (
      <UnstyledButton onClick={() => navigate('/login')}>
        <Badge color="orange" variant="filled" size="lg" leftSection={<IconCloudUpload size={14} />} role="status">
          {t('offline_sign_in_to_send', 'Sign in to send {{count}} changes', { count })}
        </Badge>
      </UnstyledButton>
    );
  } else if (count > 0) {
    status = (
      <Tooltip label={error || t('offline_waiting_desc', 'Changes made on this device are being sent.')}>
        <UnstyledButton onClick={() => void syncChanges()}>
          <Badge color="orange" variant="light" size="lg" leftSection={<IconCloudUpload size={14} />} role="status">
            {waiting}
          </Badge>
        </UnstyledButton>
      </Tooltip>
    );
  }

  if (!status && conflicts.length === 0) return null;

  return (
    <Group gap={6} wrap="nowrap">
      {status}
      {conflicts.length > 0 && (
        <UnstyledButton onClick={openConflicts} aria-label={t('conflicts_title', 'Changes to review')}>
          <Badge color="red" variant="filled" size="lg" leftSection={<IconAlertTriangle size={14} />}>
            {t('offline_conflicts', '{{count}} conflicts', { count: conflicts.length })}
          </Badge>
        </UnstyledButton>
      )}
      <ConflictsModal opened={conflictsOpened} onClose={closeConflicts} />
    </Group>
  );
};
