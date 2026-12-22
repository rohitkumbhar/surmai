import { Group, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertTriangle, IconCloudUpload, IconRefresh } from '@tabler/icons-react';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { ConflictsModal } from '@src/components/offline/ConflictsModal.tsx';
import classes from '@src/components/offline/Offline.module.css';
import { useOutbox } from '@src/lib/offline/outbox.ts';
import { syncChanges, useSyncState } from '@src/lib/offline/upload.ts';

import type { ReactNode } from 'react';

type Tone = 'warm' | 'strong' | 'info' | 'danger';

/** A status pill for the header; Tooltip needs it to take a ref. */
const Chip = forwardRef<
  HTMLSpanElement,
  { tone: Tone; icon: ReactNode; label: string; children: ReactNode; className?: string }
>(({ tone, icon, label, children, className, ...rest }, ref) => (
  <span
    ref={ref}
    {...rest}
    className={className ? `${classes.chip} ${className}` : classes.chip}
    data-tone={tone}
    role="status"
    aria-label={label}
  >
    {icon}
    {children}
  </span>
));
Chip.displayName = 'Chip';

/** Says whether the server can be reached, and what is waiting to be sent to it. */
export const ConnectionStatus = () => {
  const { offline, isMobile } = useSurmaiContext();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { outbox, conflicts } = useOutbox();
  const { syncing, needsSignIn, error } = useSyncState();
  const [conflictsOpened, { open: openConflicts, close: closeConflicts }] = useDisclosure(false);

  const count = outbox.length;
  const waiting = t('offline_changes_waiting', '{{count}} changes waiting', { count });
  // A phone's header has room for a word and a number: the whole sentence
  // stays the chip's accessible name.
  const counter = count > 0 && <span className={classes.count}>{count}</span>;

  let status = null;
  if (offline) {
    const text = count > 0 ? `${t('offline', 'Offline')} · ${waiting}` : t('offline', 'Offline');
    status = (
      <Tooltip label={t('offline_status_desc', 'The server cannot be reached. Showing data saved on this device.')}>
        <Chip tone="warm" label={text} icon={<span className={classes.dot} data-pulse />}>
          {isMobile ? (
            <>
              {t('offline', 'Offline')}
              {counter}
            </>
          ) : (
            text
          )}
        </Chip>
      </Tooltip>
    );
  } else if (syncing) {
    status = (
      <Chip tone="info" label={t('offline_syncing', 'Syncing')} icon={<IconRefresh size={14} />}>
        {t('offline_syncing', 'Syncing')}
      </Chip>
    );
  } else if (count > 0 && needsSignIn) {
    const text = t('offline_sign_in_to_send', 'Sign in to send {{count}} changes', { count });
    status = (
      <UnstyledButton onClick={() => navigate('/login')}>
        <Chip tone="strong" label={text} icon={<IconCloudUpload size={14} />}>
          {isMobile ? (
            <>
              {t('sign_in', 'Sign in')}
              {counter}
            </>
          ) : (
            text
          )}
        </Chip>
      </UnstyledButton>
    );
  } else if (count > 0) {
    status = (
      <Tooltip label={error || t('offline_waiting_desc', 'Changes made on this device are being sent.')}>
        <UnstyledButton onClick={() => void syncChanges()}>
          <Chip tone="warm" label={waiting} icon={<IconCloudUpload size={14} />}>
            {isMobile ? counter : waiting}
          </Chip>
        </UnstyledButton>
      </Tooltip>
    );
  }

  if (!status && conflicts.length === 0) return null;

  return (
    <Group gap={6} wrap="nowrap">
      {status}
      {conflicts.length > 0 && (
        <UnstyledButton
          onClick={openConflicts}
          aria-label={t('conflicts_title', 'Changes to review')}
          className={classes.chip}
          data-tone="danger"
        >
          <IconAlertTriangle size={14} />
          {isMobile ? conflicts.length : t('offline_conflicts', '{{count}} conflicts', { count: conflicts.length })}
        </UnstyledButton>
      )}
      <ConflictsModal opened={conflictsOpened} onClose={closeConflicts} />
    </Group>
  );
};
