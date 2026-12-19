import { Alert, Button, Card, Group, Modal, Stack, Table, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useOutbox } from '@src/lib/offline/outbox.ts';
import { keepMine, keepTheirs } from '@src/lib/offline/upload.ts';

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
  }[conflict.change.collection];

  const record = conflict.mine || conflict.theirs || conflict.change.seen || conflict.change.data || {};
  const name = conflict.change.collection === 'trips' ? '' : String(record.name || record.origin || '');
  return name ? `${kind}: ${name}` : kind;
};

const explanation = (conflict: Conflict, t: TFunction) => {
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

const ConflictCard = ({ conflict }: { conflict: Conflict }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const resolve = async (choice: typeof keepMine) => {
    setBusy(true);
    try {
      await choice(conflict);
      await queryClient.invalidateQueries();
    } finally {
      setBusy(false);
    }
  };

  const showFields = conflict.status === 'conflict' && !conflict.deleted && conflict.fields.length > 0;

  return (
    <Card withBorder data-testid="conflict">
      <Stack gap="xs">
        <Text fw={500}>{describe(conflict, t)}</Text>
        <Text size="sm" c="dimmed">
          {explanation(conflict, t)}
        </Text>

        {showFields && (
          <Table withTableBorder layout="fixed">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w="25%">{t('conflict_field', 'Field')}</Table.Th>
                <Table.Th>{t('conflict_mine', 'Mine')}</Table.Th>
                <Table.Th>{t('conflict_theirs', 'Theirs')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {conflict.fields.map((field) => (
                <Table.Tr key={field.field}>
                  <Table.Td>{field.field}</Table.Td>
                  <Table.Td style={{ whiteSpace: 'pre-wrap' }}>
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

        <Group justify="flex-end">
          {conflict.status === 'rejected' ? (
            <Button variant="default" loading={busy} onClick={() => resolve(keepTheirs)}>
              {t('conflict_discard', 'Discard my change')}
            </Button>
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
