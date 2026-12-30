import { Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconPlane } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/Section.module.css';
import { AddTypeButtons, SectionEmpty, SectionItem, SectionRows } from '@src/components/trip/Section.tsx';
import { transportationAddTypes } from '@src/components/trip/transportation/addTypes.ts';
import { BikeData } from '@src/components/trip/transportation/BikeData.tsx';
import { BikeForm } from '@src/components/trip/transportation/BikeForm.tsx';
import { CarRentalData } from '@src/components/trip/transportation/CarRentalData.tsx';
import { CarRentalForm } from '@src/components/trip/transportation/CarRentalForm.tsx';
import { CruiseData } from '@src/components/trip/transportation/CruiseData.tsx';
import { CruiseForm } from '@src/components/trip/transportation/CruiseForm.tsx';
import { FlightData } from '@src/components/trip/transportation/FlightData.tsx';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { GenericTransportationData } from '@src/components/trip/transportation/GenericTransportationData.tsx';
import { GenericTransportationModeForm } from '@src/components/trip/transportation/GenericTransportationModeForm.tsx';
import { ParkingData } from '@src/components/trip/transportation/ParkingData.tsx';
import { ParkingForm } from '@src/components/trip/transportation/ParkingForm.tsx';
import { listTransportations } from '@src/lib/api';
import { duplicateOf } from '@src/lib/duplicate.ts';
import { atTime, useAddFromLink } from '@src/lib/hooks/useAddFromLink.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const TransportationPanel = ({
  trip,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  refetchTrip,
}: {
  trip: Trip;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  refetchTrip: () => void;
}) => {
  const { t } = useTranslation();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const [carRentalFormOpened, { open: openRentalForm, close: closeRentalForm }] = useDisclosure(false);
  const [flightFormOpened, { open: openFlightForm, close: closeFlightForm }] = useDisclosure(false);
  const [bikeFormOpened, { open: openBikeForm, close: closeBikeForm }] = useDisclosure(false);
  const [parkingFormOpened, { open: openParkingForm, close: closeParkingForm }] = useDisclosure(false);
  const [cruiseFormOpened, { open: openCruiseForm, close: closeCruiseForm }] = useDisclosure(false);

  const [newTransportationType, setNewTransportationType] = useState<string>('flight');
  // What a new entry starts from: a copy of another, or the dates from a link
  const [prefill, setPrefill] = useState<Transportation | undefined>(undefined);
  const { isMobile } = useSurmaiContext();
  const tripId = trip.id;
  const { isPending, isError, data, error, refetch } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId || ''),
  });

  if (isError && !data) {
    throw new Error(error.message);
  }

  const rentalAgreements = (data || []).filter((t) => t.type === 'rental_car');
  const parkingEntries = (data || []).filter((t) => t.type === 'parking');
  const tickets = (data || []).filter((t) => t.type !== 'rental_car' && t.type !== 'parking');

  const refetchData = async () => {
    await refetch();
    return refetchTrip();
  };

  const addEntry = (type: string, from?: Transportation) => {
    setPrefill(from);
    if (type === 'car_rental' || type === 'rental_car') {
      openRentalForm();
    } else if (type === 'flight') {
      openFlightForm();
    } else if (type === 'bike') {
      openBikeForm();
    } else if (type === 'parking') {
      openParkingForm();
    } else if (type === 'cruise') {
      openCruiseForm();
    } else {
      setNewTransportationType(type);
      openForm();
    }
  };

  useAddFromLink('transportation', !isPending, !!trip.canUpdate, ({ type, from, to }) =>
    addEntry(type || 'flight', {
      departureTime: atTime(from, '09:00'),
      arrivalTime: atTime(to || from, '12:00'),
    } as Transportation)
  );

  const duplicate = (entry: Transportation) => addEntry(entry.type, duplicateOf(entry));

  return (
    <SectionItem
      value="transportation"
      icon={<IconPlane size={18} stroke={1.6} />}
      title={t('transportation_section_name', 'Transportation')}
      count={data?.length}
      loading={isPending}
      actions={
        trip.canUpdate && (
          <AddTypeButtons items={transportationAddTypes(t)} onAdd={addEntry} testId="add-transportation-button" />
        )
      }
    >
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('transportation_add_type', 'Add new {{type}}', {
          type: t(`transportation_${newTransportationType}`, newTransportationType),
        })}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericTransportationModeForm
          transportation={prefill}
          transportationType={newTransportationType}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => closeForm());
          }}
          onCancel={() => {
            closeForm();
          }}
        />
      </Modal>

      <Modal
        opened={flightFormOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('transportation_add_new_flight', 'Add new flight')}
        onClose={() => {
          closeFlightForm();
        }}
      >
        <FlightForm
          transportation={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => closeFlightForm());
          }}
          onCancel={() => {
            closeFlightForm();
          }}
        />
      </Modal>

      <Modal
        opened={carRentalFormOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('transportation_add_rental_car', 'Add Rental Car')}
        onClose={() => {
          closeRentalForm();
        }}
      >
        <CarRentalForm
          carRental={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => closeRentalForm());
          }}
          onCancel={() => {
            closeRentalForm();
          }}
        />
      </Modal>

      <Modal
        opened={bikeFormOpened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_add_bike', 'Add bike ride')}
        onClose={() => {
          closeBikeForm();
        }}
      >
        <BikeForm
          transportation={prefill}
          transportationType={'bike'}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => {
              closeBikeForm();
            });
          }}
          onCancel={() => {
            closeBikeForm();
          }}
        />
      </Modal>

      <Modal
        opened={parkingFormOpened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_add_parking', 'Add Parking')}
        onClose={() => {
          closeParkingForm();
        }}
      >
        <ParkingForm
          parking={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => closeParkingForm());
          }}
          onCancel={() => {
            closeParkingForm();
          }}
        />
      </Modal>

      <Modal
        opened={cruiseFormOpened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_add_cruise', 'Add cruise')}
        onClose={() => {
          closeCruiseForm();
        }}
      >
        <CruiseForm
          cruise={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData().then(() => closeCruiseForm());
          }}
          onCancel={() => {
            closeCruiseForm();
          }}
        />
      </Modal>

      {(data || []).length === 0 && (
        <SectionEmpty>
          {t('transportation_none', 'No travel booked yet. Add a flight, train, car or anything else above.')}
        </SectionEmpty>
      )}
      <SectionRows>
        {tickets.map((t: Transportation) => {
          return (
            <div key={t.id} id={`trip-entry-${t.id}`}>
              {t.type === 'flight' && (
                <FlightData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'rental_car' && (
                <CarRentalData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  rental={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'bus' && (
                <GenericTransportationData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'cruise' && (
                <CruiseData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  cruise={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'boat' && (
                <GenericTransportationData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'train' && (
                <GenericTransportationData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'car' && (
                <GenericTransportationData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
              {t.type === 'bike' && (
                <BikeData
                  refetch={refetchData}
                  tripAttachments={tripAttachments}
                  trip={trip}
                  transportation={t}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                  onDuplicate={() => duplicate(t)}
                />
              )}
            </div>
          );
        })}
      </SectionRows>

      {rentalAgreements.length > 0 && (
        <div className={classes.groupLabel}>{t('transportation_travel_rentals', 'Rentals')}</div>
      )}
      <SectionRows>
        {rentalAgreements.map((t: Transportation) => {
          return (
            <div key={t.id} id={`trip-entry-${t.id}`}>
              <CarRentalData
                refetch={refetchData}
                trip={trip}
                rental={t}
                tripAttachments={tripAttachments}
                expenseMap={expenseMap}
                tripTravellers={tripTravellers}
                onDuplicate={() => duplicate(t)}
              />
            </div>
          );
        })}
      </SectionRows>

      {parkingEntries.length > 0 && <div className={classes.groupLabel}>{t('transportation_parking', 'Parking')}</div>}
      <SectionRows>
        {parkingEntries.map((t: Transportation) => {
          return (
            <div key={t.id} id={`trip-entry-${t.id}`}>
              <ParkingData
                refetch={refetchData}
                trip={trip}
                parking={t}
                tripAttachments={tripAttachments}
                expenseMap={expenseMap}
                tripTravellers={tripTravellers}
                onDuplicate={() => duplicate(t)}
              />
            </div>
          );
        })}
      </SectionRows>
    </SectionItem>
  );
};
