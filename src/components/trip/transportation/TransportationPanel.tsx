import { Card, Container, Flex, LoadingOverlay, Modal, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { AddTransportationMenu } from '@src/components/trip/transportation/AddTransportationMenu.tsx';
import { BikeData } from '@src/components/trip/transportation/BikeData.tsx';
import { BikeForm } from '@src/components/trip/transportation/BikeForm.tsx';
import { CarRentalData } from '@src/components/trip/transportation/CarRentalData.tsx';
import { CarRentalForm } from '@src/components/trip/transportation/CarRentalForm.tsx';
import { FlightData } from '@src/components/trip/transportation/FlightData.tsx';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { GenericTransportationData } from '@src/components/trip/transportation/GenericTransportationData.tsx';
import { GenericTransportationModeForm } from '@src/components/trip/transportation/GenericTransportationModeForm.tsx';
import { ParkingData } from '@src/components/trip/transportation/ParkingData.tsx';
import { ParkingForm } from '@src/components/trip/transportation/ParkingForm.tsx';
import { listTransportations } from '@src/lib/api';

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

  const [newTransportationType, setNewTransportationType] = useState<string>('flight');
  const { isMobile } = useSurmaiContext();
  const tripId = trip.id;
  const { isPending, isError, data, error, refetch } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId || ''),
  });

  if (isPending) {
    return <LoadingOverlay visible={true} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />;
  }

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

  return (
    <Container p={'xs'} size="xl">
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={`${t('transportation_add_new', 'Add new')} ${t(newTransportationType, '{{ type }}', { type: newTransportationType })}`}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericTransportationModeForm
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
        title={t('transportation_edit_bike', 'Edit Bike `Transportation')}
        onClose={() => {
          closeBikeForm();
        }}
      >
        <BikeForm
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

      {trip.canUpdate && (
        <Flex mih={50} gap="md" justify="flex-end" align="center" direction="row" wrap="wrap">
          <AddTransportationMenu
            onClick={(type) => {
              if (type === 'car_rental') {
                openRentalForm();
              } else if (type === 'flight') {
                openFlightForm();
              } else if (type === 'bike') {
                openBikeForm();
              } else if (type === 'parking') {
                openParkingForm();
              } else {
                setNewTransportationType(type);
                openForm();
              }
            }}
          />
        </Flex>
      )}
      <Stack mt={'sm'}>
        <Title order={5}>{t('transportation_travel_timeline', 'Travel Timeline')}</Title>
        {tickets.length === 0 && (
          <Card withBorder>
            <Text c={'dimmed'}>{t('transportation_no_tickets', 'No Tickets')}</Text>
          </Card>
        )}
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
                />
              )}
            </div>
          );
        })}
      </Stack>

      <Stack mt={'sm'}>
        <Title order={5}>{t('transportation_travel_rentals', 'Rentals')}</Title>
        {rentalAgreements.length === 0 && (
          <Card withBorder>
            <Text c={'dimmed'}>{t('transportation_no_rentals', 'No Rentals')}</Text>
          </Card>
        )}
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
              />
            </div>
          );
        })}
      </Stack>

      <Stack mt={'sm'}>
        <Title order={5}>{t('transportation_parking', 'Parking')}</Title>
        {parkingEntries.length === 0 && (
          <Card withBorder>
            <Text c={'dimmed'}>{t('transportation_no_parking', 'No Parking')}</Text>
          </Card>
        )}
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
              />
            </div>
          );
        })}
      </Stack>
    </Container>
  );
};
