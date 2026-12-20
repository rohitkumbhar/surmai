import { ActionIcon, Anchor, Badge, Card, Flex, Group, Stack, Text } from '@mantine/core';
import { openContextModal } from '@mantine/modals';
import { IconEdit } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { getAttachmentUrl } from '@src/lib/api';

import type { Attachment, ConvertedExpense } from '@src/types/trips.ts';

export const ExpenseCard = ({
  expense,
  attachments,
  categoryData,
  onEdit,
}: {
  expense: ConvertedExpense;
  attachments: Attachment[];
  categoryData: Record<string, { label: string; color: string }>;
  onEdit: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();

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
        fileName: attachment.name,
        attachmentUrl: url,
      },
    });
  };

  // In its own currency when there is no converted cost, such as for an
  // expense changed on this device and not yet synced
  const shownCost = expense.convertedCost || (expense.cost?.currency ? expense.cost : undefined);

  return (
    <Card withBorder padding="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" align="flex-start">
          <Stack gap={4} style={{ flex: 1 }}>
            <Text fw={500} size="lg" lineClamp={1}>
              {expense.name}
            </Text>
            <Group>
              <NotSyncedBadge tripId={expense.trip} recordId={expense.id} />
            </Group>
          </Stack>
          <ActionIcon
            variant="default"
            aria-label={t('edit_expense', 'Edit Expense')}
            onClick={onEdit}
            title={t('edit_expense', 'Edit Expense')}
          >
            <IconEdit size={18} />
          </ActionIcon>
        </Group>

        <Flex direction="column" gap="xs" mt="xs">
          {expense.occurredOn && (
            <Group gap="xs">
              <Text size="sm" fw={500}>
                {t('date', 'Date')}:
              </Text>
              <Text size="sm" c="dimmed">
                {dayjs(expense.occurredOn).format('ll')}
              </Text>
            </Group>
          )}

          <Group gap="xs">
            <Text size="sm" fw={500}>
              {t('category', 'Category')}:
            </Text>
            <Badge variant="light" size="sm">
              {categoryData[expense.category || 'other']?.label}
            </Badge>
          </Group>

          {shownCost && (
            <Group gap="xs">
              <Text size="sm" fw={500}>
                {t('amount', 'Amount')}:
              </Text>
              <Text size="sm" fw={600} c="blue">
                {formatCost(shownCost)}
              </Text>
            </Group>
          )}
          {attachments.length > 0 && (
            <Group>
              {attachments.map((attachment) => (
                <Anchor key={attachment.id} size="sm" onClick={() => openAttachmentViewer(attachment)}>
                  {attachment.name}
                </Anchor>
              ))}
            </Group>
          )}
        </Flex>
      </Stack>
    </Card>
  );
};
