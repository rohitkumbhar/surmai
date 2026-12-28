import { Anchor, Modal, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconCar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { BookingPeople } from '@src/components/trip/BookingPeople.tsx';
import { DataLine, EntryNotes } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { GenericTransportationModeForm } from '@src/components/trip/transportation/GenericTransportationModeForm.tsx';
import { typeIcons } from '@src/components/trip/transportation/typeIcons.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { getDirectionsLink } from '@src/lib/places.ts';
import { formatSpan } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericTransportationData = ({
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
  const [opened, { open, close }] = useDisclosure(false);
  const [flightFormOpened, { open: openFlightForm, close: closeFlightForm }] = useDisclosure(false);

  // @ts-expect-error Icon type
  const TypeIcon = typeIcons[transportation.type] || IconCar;

  const transportationAttachments = tripAttachments?.filter((attachment) =>
    transportation.attachmentReferences?.includes(attachment.id)
  );

  // Get expense from map, handle null/undefined cases
  const expense = transportation.expenseId ? expenseMap.get(transportation.expenseId) : undefined;

  // Route for a drive or a ride, in the maps provider the person chose
  const directions = getDirectionsLink(
    user,
    transportation.metadata.originAddress || transportation.origin,
    transportation.metadata.destinationAddress || transportation.destination,
    'car'
  );

  return (
    <DataLine
      trip={trip}
      recordId={transportation.id}
      link={transportation.link}
      onDuplicate={onDuplicate}
      icon={<TypeIcon size={17} stroke={1.6} />}
      typeLabel={t(`transportation_${transportation.type}`, `${transportation.type}`)}
      title={
        <>
          <span>{transportation.origin}</span>
          {' → '}
          <span>{transportation.destination}</span>
        </>
      }
      meta={
        <>
          {[transportation.metadata.originAddress, transportation.metadata.destinationAddress]
            .filter(Boolean)
            .join(' → ')}
          {transportation.type === 'car' && directions && (
            <>
              {' · '}
              <Anchor href={directions} target="_blank" rel="noopener noreferrer" size="xs" fw={600}>
                {t('directions', 'Directions')}
              </Anchor>
            </>
          )}
        </>
      }
      {...formatSpan(transportation.departureTime, transportation.arrivalTime, user)}
      fields={[
        {
          label: t('transportation_provider', 'Provider'),
          value: transportation.metadata.provider?.name || transportation.metadata.provider,
        },
        { label: t('transportation_reservation', 'Reservation'), value: transportation.metadata.reservation },
        { label: t('cost', 'Cost'), value: expense?.cost ? formatCost(expense.cost) : undefined },
      ]}
      details={
        <>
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
        if (transportation.type === 'flight') {
          openFlightForm();
        } else {
          open();
        }
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_transportation', 'Delete Transportation'),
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
                message: t(
                  'transportation_deleted',
                  'Transportation from {{origin}} to {{destination}} has been deleted',
                  {
                    origin: transportation.origin,
                    destination: transportation.destination,
                  }
                ),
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
        title={t('transportation_edit_' + transportation.type, t('edit_transportation', 'Edit Transportation'))}
        onClose={close}
      >
        <GenericTransportationModeForm
          transportationType={transportation.type}
          transportation={transportation}
          exitingAttachments={transportationAttachments}
          trip={trip}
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
      <Modal
        opened={flightFormOpened}
        size={'xl'}
        fullScreen={isMobile}
        title={t('transportation_edit_flight', 'Edit Flight')}
        onClose={closeFlightForm}
      >
        <FlightForm
          transportation={transportation}
          exitingAttachments={transportationAttachments}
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
