import { IconCar } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { CruiseLine } from '@src/components/trip/itinerary/CruiseLine.tsx';
import { ItineraryRow, MapsLink, MetaLine } from '@src/components/trip/itinerary/ItineraryRow.tsx';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { typeIcons } from '@src/components/trip/transportation/typeIcons.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { isCruise } from '@src/lib/cruise.ts';
import { formatTime } from '@src/lib/time.ts';

import type { Transportation, TravellerProfile } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export const TransportationLine = ({
  transportation,
  day,
  tripTravellers = [],
}: {
  transportation: Transportation;
  day: Dayjs;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const type = transportation.type;
  // @ts-expect-error Icon type
  const TypeIcon = typeIcons[type] || IconCar;
  const leaves = dayjs(transportation.departureTime).startOf('day').isSame(day);
  const arrives = dayjs(transportation.arrivalTime).endOf('day').isSame(day.endOf('day'));
  const travellers = <TravellerBadges travellerIds={transportation.travellers} tripTravellers={tripTravellers} />;

  if (isCruise(transportation)) {
    return <CruiseLine cruise={transportation} day={day} travellers={travellers} />;
  }

  if (type === 'rental_car') {
    // A rental shows on the days it is picked up and returned
    if (!leaves && !arrives) return null;
    const company = transportation.metadata?.rentalCompany || t('unknown', 'Unknown');
    return (
      <>
        {leaves && (
          <ItineraryRow
            time={formatTime(transportation.departureTime, user)}
            icon={<IconCar size={15} stroke={1.6} />}
            title={t('pickup_rental_car', 'Pickup rental car from {{ origin }}', { origin: company })}
            meta={
              <MetaLine
                parts={[
                  transportation.origin && <MapsLink address={transportation.origin} />,
                  transportation.metadata?.confirmationCode,
                ]}
              />
            }
            details={travellers}
          />
        )}
        {arrives && (
          <ItineraryRow
            time={formatTime(transportation.arrivalTime, user)}
            icon={<IconCar size={15} stroke={1.6} />}
            title={t('return_rental_car', 'Return rental car to {{ destination }}', { destination: company })}
            meta={<MapsLink address={transportation.destination} />}
            details={travellers}
          />
        )}
      </>
    );
  }

  const arrival = arrives
    ? t('itinerary_arrives', 'arrives {{time}}', { time: formatTime(transportation.arrivalTime, user) })
    : undefined;
  return (
    <ItineraryRow
      time={
        leaves
          ? formatTime(transportation.departureTime, user)
          : arrives
            ? formatTime(transportation.arrivalTime, user)
            : t('itinerary_all_day', 'All day')
      }
      icon={<TypeIcon size={15} stroke={1.6} />}
      title={t('transportation_from_to', '{{ origin }} to {{ destination }}', {
        origin: transportation.origin,
        destination: transportation.destination,
      })}
      meta={
        <MetaLine
          parts={[
            leaves && arrival,
            transportation.metadata?.flightNumber,
            transportation.metadata?.reservation &&
              `${t('transportation_confirmation_code', 'Confirmation Code')} ${transportation.metadata.reservation}`,
            transportation.metadata?.seats && `${t('seats', 'Seats')} ${transportation.metadata.seats}`,
            leaves && transportation.metadata?.originAddress && (
              <MapsLink address={transportation.metadata?.originAddress} />
            ),
            arrives && transportation.metadata?.destinationAddress && (
              <MapsLink address={transportation.metadata?.destinationAddress} />
            ),
          ]}
        />
      }
      details={
        type === 'flight' ? (
          <>
            <FlightStatusLine transportation={transportation} />
            {travellers}
          </>
        ) : (
          travellers
        )
      }
    />
  );
};
