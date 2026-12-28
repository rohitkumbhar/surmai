import { Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconParking } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { ParkingForm } from '@src/components/trip/transportation/ParkingForm.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const ParkingData = ({
  trip,
  parking,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  parking: Transportation;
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
  const transportationAttachments = tripAttachments?.filter((attachment) =>
    parking.attachmentReferences?.includes(attachment.id)
  );

  // Get expense from map, handle null/undefined cases
  const expense = parking.expenseId ? expenseMap.get(parking.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={parking.id}
      link={parking.link}
      onDuplicate={onDuplicate}
      icon={<IconParking size={17} stroke={1.6} />}
      typeLabel={t('transportation_parking', 'Parking')}
      title={<span>{parking.metadata.provider || parking.origin || t('transportation_parking', 'Parking')}</span>}
      meta={parking.metadata.provider ? parking.origin : undefined}
      {...formatSpan(parking.departureTime, parking.arrivalTime, user)}
      fields={[
        { label: t('parking_spot_number', 'Spot Number'), value: parking.metadata.spotNumber },
        { label: t('cost', 'Cost'), value: expense?.cost?.value ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
          <TravellerBadges travellerIds={parking.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={parking.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {transportationAttachments && (
            <Attachments
              onDelete={(attachmentId) =>
                deleteTransportationAttachment(parking.id, attachmentId).then(() => refetch())
              }
              attachments={transportationAttachments}
            />
          )}
          <EntryNotes notes={parking.metadata.notes} />
        </>
      }
      onEdit={() => {
        open();
      }}
      onDelete={() => {
        deleteTransportation(parking.id, trip.id).then(() => {
          refetch();
        });
      }}
    >
      <Modal
        opened={opened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_edit_parking', 'Edit Parking')}
        onClose={() => {
          close();
        }}
      >
        <ParkingForm
          parking={parking}
          trip={trip}
          exitingAttachments={transportationAttachments}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetch();
            close();
          }}
          onCancel={() => {
            close();
          }}
        />
      </Modal>
    </DataLine>
  );
};
