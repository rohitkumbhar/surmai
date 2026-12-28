import { Anchor, Modal, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconHome } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { whereToFind } from '@src/components/places/placeAddress.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { GenericLodgingForm } from '@src/components/trip/lodging/GenericLodgingForm.tsx';
import { typeIcons } from '@src/components/trip/lodging/typeIcons.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteLodging, deleteLodgingAttachments } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { getMapsLink } from '@src/lib/places.ts';
import { countNights, formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Lodging, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericLodgingData = ({
  trip,
  lodging,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  lodging: Lodging;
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
  // @ts-expect-error Icon type
  const TypeIcon = typeIcons[lodging.type] || IconHome;
  const { user } = useCurrentUser();
  const where = whereToFind(lodging);
  // The address may be no more than the city
  const city = lodging.metadata?.place?.name === lodging.address ? undefined : lodging.metadata?.place?.name;

  const attachments = tripAttachments?.filter((attachment) => {
    return lodging.attachmentReferences?.includes(attachment.id);
  });

  // Get expense from map, handle null/undefined cases
  const expense = lodging.expenseId ? expenseMap.get(lodging.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={lodging.id}
      link={lodging.link}
      onDuplicate={onDuplicate}
      icon={<TypeIcon size={17} stroke={1.6} />}
      tone="grape"
      typeLabel={t(`lodging_${lodging.type}`, lodging.type)}
      title={lodging.name}
      meta={
        <>
          {lodging.address && (
            <Anchor href={getMapsLink(user, where.query)} target="_blank" rel="noopener noreferrer" size="xs" fw={600}>
              {where.label}
            </Anchor>
          )}
          {lodging.address && city && ' · '}
          {city}
        </>
      }
      when={formatSpan(lodging.startDate, lodging.endDate, user).when}
      whenMeta={[
        formatSpan(lodging.startDate, lodging.endDate, user).whenMeta,
        t('trip_nights', '{{count}} nights', { count: countNights(lodging.startDate, lodging.endDate) }),
      ].join(' · ')}
      fields={[
        { label: t('lodging_confirmation_code', 'Confirmation Code'), value: lodging.confirmationCode },
        { label: t('cost', 'Cost'), value: expense?.cost?.value ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
          <TravellerBadges travellerIds={lodging.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={lodging.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {attachments && (
            <Attachments
              onDelete={(attachmentId) => deleteLodgingAttachments(lodging.id, attachmentId).then(() => refetch())}
              attachments={attachments}
            />
          )}
          <EntryNotes notes={lodging.metadata?.notes} />
        </>
      }
      onEdit={() => {
        openForm();
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_lodging', 'Delete Lodging'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteLodging(lodging.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('lodging_section_name', 'Lodging'),
                message: t('lodging_deleted', 'Lodging at {{name}} has been deleted', { name: lodging.name }),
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
        title={t('edit_lodging', 'Edit Lodging')}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericLodgingForm
          type={lodging.type}
          lodging={lodging}
          exitingAttachments={attachments}
          trip={trip}
          tripTravellers={tripTravellers}
          expenseMap={expenseMap}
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
