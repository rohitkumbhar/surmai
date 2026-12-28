import { ActionIcon, Anchor, Badge, Table, Text, Tooltip } from '@mantine/core';
import { openContextModal } from '@mantine/modals';
import { IconPaperclip, IconPencil } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import classes from '@src/components/trip/expenses/Expenses.module.css';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { attachmentFileName, getAttachmentUrl } from '@src/lib/api';

import type { Attachment, ConvertedExpense, TravellerProfile } from '@src/types/trips.ts';

/** One expense as a table row: when, what, its category, who shares it, and how much. */
export const ExpenseRow = ({
  expense,
  attachments,
  categoryData,
  tripTravellers = [],
  onEdit,
}: {
  expense: ConvertedExpense;
  attachments: Attachment[];
  categoryData: Record<string, { label: string; color: string }>;
  tripTravellers?: TravellerProfile[];
  onEdit: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const nameId = useId();

  const openAttachmentViewer = (attachment: Attachment) => {
    const url = getAttachmentUrl(attachment, attachment.file);
    openContextModal({
      modal: 'attachmentViewer',
      title: attachment.name,
      radius: 'md',
      withCloseButton: true,
      fullScreen: isMobile,
      size: 'auto',
      innerProps: {
        fileName: attachmentFileName(attachment),
        attachmentUrl: url,
      },
    });
  };

  // In its own currency when there is no converted cost, such as for an
  // expense changed on this device and not yet synced
  const shownCost = expense.convertedCost || expense.cost;
  const converted =
    expense.convertedCost && expense.cost?.currency && expense.convertedCost.currency !== expense.cost.currency
      ? formatCost(expense.cost)
      : undefined;
  const sharedWith = (expense.splits || [])
    .map((split) => tripTravellers.find((traveller) => traveller.id === split.travellerId)?.legalName)
    .filter(Boolean);
  const category = categoryData[expense.category || 'other'];

  return (
    <Table.Tr className={classes.row}>
      <Table.Td className={`${classes.date} surmai-numbers`}>
        {expense.occurredOn ? dayjs(expense.occurredOn).format('ll') : '—'}
      </Table.Td>
      <Table.Td className={classes.name}>
        <Text size="sm" fw={600} span id={nameId}>
          {expense.name}
        </Text>
        <NotSyncedBadge tripId={expense.trip} recordId={expense.id} />
        {expense.notes && (
          <Text size="xs" c="dimmed" lineClamp={1}>
            {expense.notes}
          </Text>
        )}
      </Table.Td>
      <Table.Td className={classes.category}>
        <Badge variant="light" color={category?.color} size="sm">
          {category?.label}
        </Badge>
      </Table.Td>
      <Table.Td className={classes.details}>
        <BookingPeople paidBy={expense.paidBy} tripTravellers={tripTravellers} />
        {sharedWith.length > 0 && (
          <Text size="xs" c="dimmed">
            {t('expense_split_between', 'Split: {{names}}', { names: sharedWith.join(', ') })}
          </Text>
        )}
        {attachments.map((attachment) => (
          <Anchor
            key={attachment.id}
            component="button"
            size="xs"
            className={classes.file}
            onClick={() => openAttachmentViewer(attachment)}
          >
            <IconPaperclip size={12} aria-hidden /> {attachment.name}
          </Anchor>
        ))}
      </Table.Td>
      <Table.Td className={`${classes.amount} surmai-numbers`}>
        {shownCost && <b>{formatCost(shownCost)}</b>}
        {converted && (
          <Text size="xs" c="dimmed">
            {converted}
          </Text>
        )}
      </Table.Td>
      <Table.Td className={classes.actions}>
        <Tooltip label={t('edit_expense', 'Edit Expense')} openDelay={400}>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={t('edit_expense', 'Edit Expense')}
            aria-describedby={nameId}
            onClick={onEdit}
          >
            <IconPencil size={17} stroke={1.6} />
          </ActionIcon>
        </Tooltip>
      </Table.Td>
    </Table.Tr>
  );
};
