import { Combobox, Text, TextInput, useCombobox } from '@mantine/core';
import { IconBed, IconMapPin, IconTrain } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/places/PlaceField.module.css';
import { suggestPlaces } from '@src/lib/api';

import type { PlacesOnly, PlaceSuggestion } from '@src/lib/api';
import type { Place, Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

/** How long to wait for the next letter, and for places that are still on their way */
const NEXT_LETTER = 250;
const ASK_AGAIN = 1500;

const ICONS: Record<string, typeof IconBed> = {
  hotel: IconBed,
  hostel: IconBed,
  guest_house: IconBed,
  motel: IconBed,
  apartment: IconBed,
  station: IconTrain,
  halt: IconTrain,
  bus_station: IconTrain,
  ferry_terminal: IconTrain,
};

type Picked = { place: PlaceSuggestion; destination?: Place };

/** What the fields made of this one have in common */
export type PlaceFieldProps = {
  trip: Trip;
  /** The destination of the entry, whose places go first */
  destinationId?: string;
  defaultValue?: string;
  onChange: (text: string) => void;
  label: string;
  description: string;
  error?: ReactNode;
  /** Whether the field has to be filled in. It does unless said otherwise. */
  required?: boolean;
  /** Suggests nothing but places to sleep, or nothing but stations */
  only?: PlacesOnly;
  'data-testid'?: string;
};

/**
 * A text field with suggestions of places by name near the trip's
 * destinations. Anything else can be typed as well. Without the places of the
 * explorer it is a plain field.
 */
export const PlaceField = ({
  trip,
  destinationId,
  only,
  textOf,
  defaultValue,
  onChange,
  onPick,
  name,
  placeholder,
  searchPlaceholder = placeholder,
  label,
  description,
  error,
  required = true,
  'data-testid': testId,
}: PlaceFieldProps & {
  /** What to write in the field for a place that is picked */
  textOf: (picked: Picked) => string;
  /** After onChange with the text of the place */
  onPick: (picked: Picked) => void;
  name: string;
  placeholder?: string;
  /** What to say instead while there are places to suggest */
  searchPlaceholder?: string;
}) => {
  const { t } = useTranslation();
  const { placesExplorerEnabled, offline } = useSurmaiContext();
  const [value, setValue] = useState(defaultValue || '');
  // What to look for: only what is being typed, not what was there or was picked
  const [typed, setTyped] = useState('');
  const [places, setPlaces] = useState<PlaceSuggestion[]>([]);
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setTyped('');
    },
  });
  const { openDropdown, resetSelectedOption } = combobox;
  const canSuggest = !!placesExplorerEnabled && !offline;

  useEffect(() => {
    if (!canSuggest || typed.trim().length < 2) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const found = await suggestPlaces(trip.id, { text: typed, destinationId, only });
        if (stopped) {
          return;
        }
        setPlaces(found.places);
        resetSelectedOption();
        if (found.places.length > 0) {
          openDropdown();
        }
        if (found.preparing) {
          timer = setTimeout(ask, ASK_AGAIN);
        }
      } catch {
        // It can be typed all the same
        if (!stopped) {
          setPlaces([]);
        }
      }
    };
    timer = setTimeout(ask, NEXT_LETTER);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [canSuggest, typed, trip.id, destinationId, only, openDropdown, resetSelectedOption]);

  const destinationOf = (place: PlaceSuggestion) => trip.destinations?.find((d) => d.id === place.destinationId);

  const pick = (id: string) => {
    const place = places.find((each) => each.id === id);
    if (place) {
      const picked = { place, destination: destinationOf(place) };
      const text = textOf(picked);
      setValue(text);
      onChange(text);
      onPick(picked);
    }
    combobox.closeDropdown();
  };

  return (
    <Combobox store={combobox} onOptionSubmit={pick}>
      <Combobox.Target>
        <TextInput
          name={name}
          data-testid={testId}
          label={label}
          description={description}
          placeholder={canSuggest ? searchPlaceholder : placeholder}
          required={required}
          error={error}
          value={value}
          onChange={(event) => {
            const text = event.currentTarget.value;
            setValue(text);
            onChange(text);
            setTyped(text);
            if (text.trim().length < 2) {
              setPlaces([]);
            }
          }}
          onBlur={() => {
            combobox.closeDropdown();
            setTyped('');
          }}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={places.length === 0}>
        <Combobox.Options mah={300} style={{ overflowY: 'auto' }} aria-label={t('address_suggestions', 'Places')}>
          {places.map((place) => {
            const KindIcon = ICONS[place.kind] || IconMapPin;
            return (
              <Combobox.Option value={place.id} key={place.id}>
                <div className={classes.option}>
                  <KindIcon size={16} aria-hidden />
                  <div>
                    <Text size="sm" truncate>
                      {place.name}
                    </Text>
                    <Text size="xs" c="dimmed" truncate>
                      {place.address || destinationOf(place)?.name}
                    </Text>
                  </div>
                </div>
              </Combobox.Option>
            );
          })}
        </Combobox.Options>
        <div className={classes.credit}>{t('explorer_osm_credit', 'Places from OpenStreetMap contributors')}</div>
      </Combobox.Dropdown>
    </Combobox>
  );
};
