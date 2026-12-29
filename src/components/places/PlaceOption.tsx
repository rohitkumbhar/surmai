import { Combobox, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { otherName } from '@src/lib/placeNames.ts';

import type { Place } from '@src/types/trips';

/** A city or town to choose, with the name it was found by and where it is */
export function PlaceOption({ place, typed = '' }: { place: Place; typed?: string }) {
  const { i18n } = useTranslation();
  const other = otherName(place, typed, i18n?.language || 'en');
  return (
    <Combobox.Option value={place.id}>
      <Group gap={'xs'}>
        <Text size={'sm'}>{other ? `${place.name} (${other})` : place.name}</Text>
        <Text size={'xs'} c={'dimmed'}>
          {[place.stateName, place.countryName].filter(Boolean).join(', ')}
        </Text>
      </Group>
    </Combobox.Option>
  );
}
