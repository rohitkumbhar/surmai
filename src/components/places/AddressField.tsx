import { Text } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { addressFor, locationAt, locationOf, stationAddressFor } from '@src/components/places/placeAddress.ts';
import { PlaceField } from '@src/components/places/PlaceField.tsx';

import type { PlaceFieldProps } from '@src/components/places/PlaceField.tsx';
import type { PlaceSuggestion } from '@src/lib/api';
import type { EntryLocation, Place } from '@src/types/trips.ts';

export type PickedPlace = { place: PlaceSuggestion; location: EntryLocation; destination?: Place };

/**
 * An address, with suggestions of hotels, stations and sights by name. It says
 * which place was picked, since that may not be clear from the address.
 */
export const AddressField = ({
  name = 'address',
  location,
  onChange,
  onPick,
  ...props
}: PlaceFieldProps & {
  name?: string;
  /** The place that was picked for the address before */
  location?: EntryLocation;
  /** After onChange with the address of the place */
  onPick: (picked: PickedPlace) => void;
}) => {
  const { t } = useTranslation();
  const [picked, setPicked] = useState(() => locationAt(props.defaultValue, location));
  const { only } = props;
  const stationHint = t('station_address_placeholder', 'Station, stop or port');
  const textFor = only === 'stations' ? stationAddressFor : addressFor;
  return (
    <>
      <PlaceField
        {...props}
        name={name}
        placeholder={only === 'stations' ? stationHint : undefined}
        searchPlaceholder={
          only === 'stays'
            ? t('address_search_hint_stays', 'Address, or the name of a hotel')
            : only === 'stations'
              ? stationHint
              : t('address_search_hint', 'Address, or the name of a hotel, station or sight')
        }
        textOf={({ place, destination }) => textFor(place, destination?.name)}
        onChange={(address) => {
          setPicked(undefined);
          onChange(address);
        }}
        onPick={({ place, destination }) => {
          const found = locationOf(place, textFor(place, destination?.name));
          setPicked(found);
          onPick({ place, destination, location: found });
        }}
      />
      {picked && (
        <Text size="xs" c="dimmed" mt={4} role="status">
          {t('address_place', 'The pin goes to {{name}}', { name: picked.name })}
        </Text>
      )}
    </>
  );
};
