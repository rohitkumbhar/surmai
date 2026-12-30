import { List, Modal, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconAnchor } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { CruiseForm } from '@src/components/trip/transportation/CruiseForm.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { cruiseOf } from '@src/lib/cruise.ts';
import { fromStored } from '@src/lib/localTime.ts';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const CruiseData = ({
  trip,
  cruise,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  cruise: Transportation;
  refetch: () => void;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  /** Starts a new entry from a copy of this one */
  onDuplicate?: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { user } = useCurrentUser();
  const [opened, { open, close }] = useDisclosure(false);
  const details = cruiseOf(cruise);
  const cruiseAttachments = tripAttachments?.filter((attachment) =>
    cruise.attachmentReferences?.includes(attachment.id)
  );
  const expense = cruise.expenseId ? expenseMap.get(cruise.expenseId) : undefined;
  const name = details?.ship || cruise.metadata.provider || t('transportation_cruise', 'Cruise');

  return (
    <DataLine
      trip={trip}
      recordId={cruise.id}
      link={cruise.link}
      onDuplicate={onDuplicate}
      icon={<IconAnchor size={17} stroke={1.6} />}
      typeLabel={t('transportation_cruise', 'Cruise')}
      title={name}
      meta={[details?.ship && cruise.metadata.provider, `${cruise.origin} → ${cruise.destination}`]
        .filter(Boolean)
        .join(' · ')}
      {...formatSpan(cruise.departureTime, cruise.arrivalTime, user)}
      fields={[
        { label: t('cruise_cabin', 'Cabin'), value: details?.cabin },
        { label: t('transportation_reservation', 'Reservation'), value: cruise.metadata.reservation },
        { label: t('cost', 'Cost'), value: expense?.cost ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
          {!!details?.portCalls.length && (
            <List type="ordered" size="sm" w="100%" aria-label={t('cruise_ports', 'Ports of call')}>
              {details.portCalls.map((call, index) => {
                const { when, whenMeta } = formatSpan(fromStored(call.arrival), fromStored(call.allAboard), user);
                return (
                  <List.Item key={`${call.place.id}-${index}`}>
                    <Text span size="sm" fw={600}>
                      {call.place.name}
                    </Text>
                    <Text span size="sm" c="dimmed" className="surmai-numbers">
                      {[' ', when, whenMeta, call.tender && t('cruise_tender_short', 'Tender')]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </List.Item>
                );
              })}
            </List>
          )}
          <TravellerBadges travellerIds={cruise.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={cruise.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {cruiseAttachments && (
            <Attachments
              onDelete={(attachmentId) =>
                deleteTransportationAttachment(cruise.id, attachmentId).then(() => refetch())
              }
              attachments={cruiseAttachments}
            />
          )}
          <EntryNotes notes={cruise.metadata.notes} />
        </>
      }
      onEdit={open}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_cruise', 'Delete cruise'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteTransportation(cruise.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('transportation_section_name', 'Transportation'),
                message: t('cruise_deleted', 'The cruise {{name}} has been deleted', { name }),
              });
              refetch();
            });
          },
        });
      }}
    >
      <Modal
        opened={opened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_edit_cruise', 'Edit cruise')}
        onClose={close}
      >
        <CruiseForm
          cruise={cruise}
          trip={trip}
          exitingAttachments={cruiseAttachments}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetch();
            close();
          }}
          onCancel={close}
        />
      </Modal>
    </DataLine>
  );
};
