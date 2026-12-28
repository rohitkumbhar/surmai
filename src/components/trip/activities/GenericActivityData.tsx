import { Anchor, Badge, Modal, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconTicket } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { whereToFind } from '@src/components/places/placeAddress.ts';
import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteActivity, deleteActivityAttachments } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { getMapsLink } from '@src/lib/places.ts';
import { formatSpan } from '@src/lib/time.ts';

import type { Activity, Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericActivityData = ({
  trip,
  activity,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  activity: Activity;
  refetch: () => void;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  /** Starts a new entry from a copy of this one */
  onDuplicate?: () => void;
}) => {
  const { t } = useTranslation();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const { isMobile } = useSurmaiContext();
  const { user } = useCurrentUser();
  const where = whereToFind(activity);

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
      onDuplicate={onDuplicate}
      icon={<IconTicket size={17} stroke={1.6} />}
      tone="teal"
      typeLabel={t('activity_label', 'Activity')}
      title={
        <>
          <span>{activity.name}</span>
          {activity.metadata?.isDraft && (
            <Badge color="orange" size="xs" variant="light" ml={6}>
              {t('activity_draft', 'Draft')}
            </Badge>
          )}
        </>
      }
      meta={
        <>
          {activity.address && (
            <Anchor href={getMapsLink(user, where.query)} target="_blank" rel="noopener noreferrer" size="xs" fw={600}>
              {where.label}
            </Anchor>
          )}
          {activity.address && activity.description && ' · '}
          {activity.description && (
            <Text span size="xs" c="dimmed" lineClamp={1}>
              {activity.description}
            </Text>
          )}
        </>
      }
      {...formatSpan(activity.startDate, activity.endDate, user)}
      fields={[{ label: t('cost', 'Cost'), value: expense?.cost?.value ? formatCost(expense.cost) : undefined }]}
      details={
        <>
          <TravellerBadges travellerIds={activity.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={activity.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {attachments && (
            <Attachments
              onDelete={(attachmentId) => deleteActivityAttachments(activity.id, attachmentId).then(() => refetch())}
              attachments={attachments}
            />
          )}
          <EntryNotes notes={activity.metadata?.notes} />
        </>
      }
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
    </DataLine>
  );
};
