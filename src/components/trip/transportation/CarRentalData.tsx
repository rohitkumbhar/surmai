import { Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { CarRentalForm } from '@src/components/trip/transportation/CarRentalForm.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const CarRentalData = ({
  trip,
  rental,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  onDuplicate,
}: {
  trip: Trip;
  rental: Transportation;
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
    rental.attachmentReferences?.includes(attachment.id)
  );

  // Get expense from map, handle null/undefined cases
  const expense = rental.expenseId ? expenseMap.get(rental.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={rental.id}
      link={rental.link}
      onDuplicate={onDuplicate}
      icon={<IconCar size={17} stroke={1.6} />}
      typeLabel={t('transportation_rental_car', 'Car Rental')}
      title={<span>{rental.metadata.rentalCompany || t('transportation_rental_car', 'Car Rental')}</span>}
      meta={[rental.origin, rental.destination].filter(Boolean).join(' → ')}
      {...formatSpan(rental.departureTime, rental.arrivalTime, user)}
      fields={[
        { label: t('transportation_reservation', 'Reservation'), value: rental.metadata.confirmationCode },
        { label: t('cost', 'Cost'), value: expense?.cost?.value ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
          <TravellerBadges travellerIds={rental.travellers} tripTravellers={tripTravellers} />
          <BookingPeople bookedBy={rental.bookedBy} paidBy={expense?.paidBy} tripTravellers={tripTravellers} />
          {transportationAttachments && (
            <Attachments
              onDelete={(attachmentId) => deleteTransportationAttachment(rental.id, attachmentId).then(() => refetch())}
              attachments={transportationAttachments}
            />
          )}
          <EntryNotes notes={rental.metadata.notes} />
        </>
      }
      onEdit={() => {
        open();
      }}
      onDelete={() => {
        deleteTransportation(rental.id, trip.id).then(() => {
          refetch();
        });
      }}
    >
      <Modal
        opened={opened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_edit_rental_car', 'Edit Rental Car')}
        onClose={() => {
          close();
        }}
      >
        <CarRentalForm
          carRental={rental}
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
