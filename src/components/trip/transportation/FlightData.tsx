import { Modal, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconPlaneInflight } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { AirTrailFlightLine } from '@src/components/airtrail/AirTrailFlightLine.tsx';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const FlightData = ({
  trip,
  transportation,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  transportation: Transportation;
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
  const [flightFormOpened, { open: openFlightForm, close: closeFlightForm }] = useDisclosure(false);

  const transportationAttachments = tripAttachments?.filter((attachment) =>
    transportation.attachmentReferences?.includes(attachment.id)
  );

  // Get expense from map, handle null/undefined cases
  const expense = transportation.expenseId ? expenseMap.get(transportation.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={transportation.id}
      link={transportation.link}
      onDuplicate={onDuplicate}
      icon={<IconPlaneInflight size={17} stroke={1.6} />}
      typeLabel={t('transportation_flight', 'Flight')}
      title={
        <>
          <span>{transportation.origin}</span>
          {' → '}
          <span>{transportation.destination}</span>
        </>
      }
      meta={[
        [transportation.metadata.origin?.name, transportation.metadata.destination?.name].filter(Boolean).join(' → '),
        [transportation.metadata.originAddress, transportation.metadata.destinationAddress].filter(Boolean).join(' → '),
      ]
        .filter(Boolean)
        .join(' · ')}
      {...formatSpan(transportation.departureTime, transportation.arrivalTime, user)}
      fields={[
        {
          label: t('flight_number', 'Flight Number'),
          value: [
            transportation.metadata.flightNumber,
            transportation.metadata.provider?.name || transportation.metadata.provider,
          ]
            .filter(Boolean)
            .join(' · '),
        },
        {
          label: t('transportation_confirmation_code', 'Confirmation Code'),
          value: transportation.metadata.reservation,
        },
        { label: t('seats', 'Seats'), value: transportation.metadata.seats },
        { label: t('cost', 'Cost'), value: expense?.cost ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
          <FlightStatusLine transportation={transportation} />
          <AirTrailFlightLine tripId={trip.id} transportation={transportation} />
          <TravellerBadges travellerIds={transportation.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={transportation.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {transportationAttachments && (
            <Attachments
              onDelete={(attachmentId) =>
                deleteTransportationAttachment(transportation.id, attachmentId).then(() => refetch())
              }
              attachments={transportationAttachments}
            />
          )}
          <EntryNotes notes={transportation.metadata.notes} />
        </>
      }
      onEdit={() => {
        openFlightForm();
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_flight', 'Delete Flight'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteTransportation(transportation.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('transportation_section_name', 'Transportation'),
                message: t('flight_deleted', 'Flight from {{origin}} to {{destination}} has been deleted', {
                  origin: transportation.origin,
                  destination: transportation.destination,
                }),
              });
              refetch();
            });
          },
        });
      }}
    >
      <Modal
        opened={flightFormOpened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_edit_flight', 'Edit Flight')}
        onClose={closeFlightForm}
      >
        <FlightForm
          transportation={transportation}
          exitingAttachments={transportationAttachments}
          expenseMap={expenseMap}
          trip={trip}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetch();
            closeFlightForm();
          }}
          onCancel={() => {
            closeFlightForm();
          }}
        />
      </Modal>
    </DataLine>
  );
};
