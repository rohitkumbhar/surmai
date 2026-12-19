import { Anchor, Badge, Box, Grid, Group, Modal, rem, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconActivity } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { DataLine } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteActivity, deleteActivityAttachments } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { getMapsLink } from '@src/lib/places.ts';
import { formatDate, formatTime } from '@src/lib/time.ts';

import type { Activity, Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericActivityData = ({
  trip,
  activity,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  activity: Activity;
  refetch: () => void;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const { isMobile } = useSurmaiContext();
  const { user } = useCurrentUser();

  const attachments = tripAttachments?.filter((attachment) => {
    return activity.attachmentReferences?.includes(attachment.id);
  });

  // Get expense from map, handle null/undefined cases
  const expense = activity.expenseId ? expenseMap.get(activity.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={activity.id}
      link={activity.link}
      onEdit={() => {
        openForm();
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_activity', 'Delete Activity'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteActivity(activity.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('activity_label', 'Activity'),
                message: t('activity_deleted', 'Activity {{name}} has been deleted', { name: activity.name }),
              });
              refetch();
            });
          },
        });
      }}
    >
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('activity_edit', 'Edit Activity')}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericActivityForm
          activity={activity}
          trip={trip}
          exitingAttachments={attachments}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetch();
            closeForm();
          }}
          onCancel={() => {
            closeForm();
          }}
        />
      </Modal>
      <Grid align={'top'} p={'xs'} grow={false}>
        <Grid.Col span={{ base: 12, sm: 12, md: 1, lg: 1 }} p={'md'}>
          <Box component="div" visibleFrom={'md'}>
            <IconActivity
              size={'var(--mantine-font-size-xs)'}
              stroke={0.5}
              style={{
                color: 'var(--mantine-primary-color-6)',
                width: rem(50),
                height: rem(50),
              }}
            />
          </Box>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_name', 'Name')}
          </Text>
          <Group gap="xs">
            <Text size="md">{activity.name}</Text>
            {activity.metadata?.isDraft && (
              <Badge color="orange" size="xs" variant="light">
                {t('activity_draft', 'Draft')}
              </Badge>
            )}
          </Group>
          <Text size="sm" c={'dimmed'} lineClamp={1}>
            {activity.description}
          </Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('activity_start_date', 'Start Date')}
          </Text>
          <Text size="md">{formatDate('', activity.startDate)}</Text>
          <Text size="md">{formatTime(activity.startDate, user)}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('activity_end_date', 'End Date')}
          </Text>
          {activity.endDate && (
            <>
              <Text size="md">{formatDate('', activity.endDate)}</Text>
              <Text size="md">{formatTime(activity.endDate, user)}</Text>
            </>
          )}
          {!activity.endDate && <Text size="md">{t('end_date_not_set', 'Not Set')}</Text>}
        </Grid.Col>

        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 3 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_address', 'Address')}
          </Text>
          {activity.address && (
            <Anchor href={getMapsLink(user, activity.address)} target={'_blank'} c={'var(--mantine-primary-color-6)">'}>
              <Text size="md">{activity.address} </Text>
            </Anchor>
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('cost', 'Cost')}
          </Text>
          <Text size="md">{formatCost(expense?.cost)}</Text>
        </Grid.Col>
      </Grid>
      <TravellerBadges travellerIds={activity.travellers} tripTravellers={tripTravellers} />
      {attachments && (
        <Attachments
          attachments={attachments}
          onDelete={(attachmentId) => {
            return deleteActivityAttachments(activity.id, attachmentId).then(() => refetch());
          }}
        />
      )}
    </DataLine>
  );
};
