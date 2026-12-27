import { Alert, Button, Card, Group, Modal, Stack, Table, Text } from '@mantine/core';
import {
  IconAlertTriangle,
  IconBed,
  IconChecklist,
  IconNotebook,
  IconNotes,
  IconReceipt,
  IconRoute,
  IconTicket,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/offline/Offline.module.css';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { useOutbox } from '@src/lib/offline/outbox.ts';
import { keepMine, keepTheirs, tryAgain } from '@src/lib/offline/upload.ts';

import type { Conflict } from '@src/lib/offline/outbox.ts';
import type { TFunction } from 'i18next';

const DATE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;

/** A field value as a person would write it. */
const formatValue = (value: unknown, t: TFunction): string => {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
    return t('conflict_empty', '(empty)');
  }
  if (typeof value === 'string') {
    if (DATE.test(value)) return dayjs(value.replace(' ', 'T').replace(/Z$/, '')).format('lll');
    // Notes are stored as HTML
    if (/<[a-z][\s\S]*>/i.test(value)) {
      return new DOMParser().parseFromString(value, 'text/html').body.textContent || '';
    }
    return value;
  }
  if (typeof value === 'object' && value && 'value' in value && 'currency' in value) {
    const cost = value as { value: unknown; currency: unknown };
    return `${cost.value} ${cost.currency}`;
  }
  if (Array.isArray(value)) return value.map((item) => formatValue(item, t)).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const describe = (conflict: Conflict, t: TFunction) => {
  const kind = {
    trip_expenses: t('expense', 'Expense'),
    transportations: t('transportation', 'Transportation'),
    lodgings: t('lodging', 'Lodging'),
    activities: t('activity', 'Activity'),
    trips: t('notes', 'Notes'),
    trip_list_items: t('list_entry', 'List entry'),
    trip_journal: t('journal_note', 'Journal note'),
  }[conflict.change.collection];

  const record = conflict.mine || conflict.theirs || conflict.change.seen || conflict.change.data || {};
  const name = conflict.change.collection === 'trips' ? '' : String(record.name || record.origin || '');
  return name ? `${kind}: ${name}` : kind;
};

const explanation = (conflict: Conflict, t: TFunction) => {
  if (conflict.status === 'rejected' && conflict.reason === 'trip-gone') {
    return t(
      'conflict_trip_gone',
      'You can no longer edit this trip, or it was deleted. Try again once you can edit it again, or discard the change.'
    );
  }
  if (conflict.status === 'rejected' && conflict.reason === 'failed') {
    return t(
      'conflict_failed',
      'Your server failed to save this change several times ({{message}}). Try again later, or discard the change.',
      { message: conflict.message || '' }
    );
  }
  if (conflict.status === 'rejected') {
    return t('conflict_rejected', 'Your server did not accept this change: {{message}}', {
      message: conflict.message || '',
    });
  }
  if (conflict.deleted) {
    return t(
      'conflict_deleted',
      'Someone deleted this after you changed it. Keep mine brings it back with your changes.'
    );
  }
  if (conflict.change.action === 'delete') {
    return t(
      'conflict_changed_before_delete',
      'Someone changed this after you deleted it. Keep mine deletes it anyway.'
    );
  }
  return t('conflict_changed', 'Someone else changed the same fields while you were offline.');
};

const ICONS = {
  trip_expenses: IconReceipt,
  transportations: IconRoute,
  lodgings: IconBed,
  activities: IconTicket,
  trips: IconNotes,
  trip_list_items: IconChecklist,
  trip_journal: IconNotebook,
};

// Kept as one value, so two people's edits to them are not combined
const WHOLE_FIELDS = new Set(['notes', 'metadata', 'text']);

// An id, which says nothing to a person
const INTERNAL_FIELDS = new Set(['author']);

/** What a change the server did not apply would have set, to show before it is discarded. */
const changedValues = (conflict: Conflict): [string, unknown][] => {
  const { change } = conflict;
  if (change.action === 'create') {
    return Object.entries(change.data || {}).filter(([key]) => !INTERNAL_FIELDS.has(key));
  }
  if (change.action === 'update') return Object.entries(change.fields || {}).map(([key, field]) => [key, field.new]);
  return [];
};

const ConflictCard = ({ conflict }: { conflict: Conflict }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const resolve = async (choice: typeof keepMine) => {
    setBusy(true);
    try {
      await choice(conflict);
      await refreshTrips(queryClient, [conflict.change.tripId]);
    } finally {
      setBusy(false);
    }
  };

  const showFields = conflict.status === 'conflict' && !conflict.deleted && conflict.fields.length > 0;
  const wholeFields = showFields && conflict.fields.some((field) => WHOLE_FIELDS.has(field.field));
  const values = conflict.status === 'rejected' ? changedValues(conflict) : [];
  const Icon = ICONS[conflict.change.collection] || IconNotes;

  return (
    <Card withBorder data-testid="conflict" className={classes.conflict}>
      <Stack gap="sm">
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <div className={classes.conflictIcon} data-tone={conflict.status === 'rejected' ? 'danger' : undefined}>
            {conflict.status === 'rejected' ? <IconAlertTriangle size={17} /> : <Icon size={17} />}
          </div>
          <div>
            <Text fw={600} size="sm">
              {describe(conflict, t)}
            </Text>
            <Text size="sm" c="dimmed">
              {explanation(conflict, t)}
            </Text>
          </div>
        </Group>

        {wholeFields && (
          <Text size="xs" c="dimmed">
            {t(
              'conflict_whole_field',
              'Notes and details are compared as a whole, so keeping one version replaces the other. Copy anything you want to keep from the other version first.'
            )}
          </Text>
        )}

        {conflict.status === 'rejected' && conflict.change.action === 'delete' && (
          <Text size="sm">{t('conflict_rejected_delete', 'Your change deleted this.')}</Text>
        )}

        {values.length > 0 && (
          <Table withTableBorder layout="fixed" className={classes.compare}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w="25%">{t('conflict_field', 'Field')}</Table.Th>
                <Table.Th>{t('conflict_mine', 'Mine')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {values.map(([field, value]) => (
                <Table.Tr key={field}>
                  <Table.Td className={classes.fieldName}>{field}</Table.Td>
                  <Table.Td style={{ whiteSpace: 'pre-wrap' }}>{formatValue(value, t)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}

        {showFields && (
          <Table withTableBorder withColumnBorders layout="fixed" className={classes.compare}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w="25%">{t('conflict_field', 'Field')}</Table.Th>
                <Table.Th className={classes.mine}>{t('conflict_mine', 'Mine')}</Table.Th>
                <Table.Th>{t('conflict_theirs', 'Theirs')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {conflict.fields.map((field) => (
                <Table.Tr key={field.field}>
                  <Table.Td className={classes.fieldName}>{field.field}</Table.Td>
                  <Table.Td className={classes.mine} style={{ whiteSpace: 'pre-wrap' }}>
                    {conflict.change.action === 'delete'
                      ? t('conflict_deleted_mine', '(deleted)')
                      : formatValue(field.mine, t)}
                  </Table.Td>
                  <Table.Td style={{ whiteSpace: 'pre-wrap' }}>{formatValue(field.theirs, t)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}

        <Group justify="flex-end" gap="xs" className={classes.actions}>
          {conflict.status === 'rejected' ? (
            <>
              <Button variant="default" loading={busy} onClick={() => resolve(keepTheirs)}>
                {t('conflict_discard', 'Discard my change')}
              </Button>
              <Button loading={busy} onClick={() => resolve(tryAgain)}>
                {t('conflict_try_again', 'Try again')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="default" loading={busy} onClick={() => resolve(keepTheirs)}>
                {t('conflict_keep_theirs', 'Keep theirs')}
              </Button>
              <Button loading={busy} onClick={() => resolve(keepMine)}>
                {t('conflict_keep_mine', 'Keep mine')}
              </Button>
            </>
          )}
        </Group>
      </Stack>
    </Card>
  );
};

/** Changes made offline that could not be applied as they were, one decision each. */
export const ConflictsModal = ({ opened, onClose }: { opened: boolean; onClose: () => void }) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { conflicts } = useOutbox();

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('conflicts_title', 'Changes to review')}
      size="lg"
      fullScreen={isMobile}
    >
      <Stack>
        {conflicts.length === 0 ? (
          <Alert color="green">{t('conflicts_none', 'Nothing left to review.')}</Alert>
        ) : (
          <Text size="sm">
            {t(
              'conflicts_desc',
              'These changes made on this device could not be sent as they were. Nothing has been overwritten. Choose which version to keep.'
            )}
          </Text>
        )}
        {conflicts.map((conflict) => (
          <ConflictCard key={conflict.id} conflict={conflict} />
        ))}
      </Stack>
    </Modal>
  );
};
