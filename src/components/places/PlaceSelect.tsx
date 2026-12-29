import { Anchor, Combobox, Group, Text, TextInput, useCombobox } from '@mantine/core';
import { useClickOutside } from '@mantine/hooks';
import { nanoid } from 'nanoid';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PlaceOption } from '@src/components/places/PlaceOption.tsx';
import { searchPlaces } from '@src/lib/api';

import type { UseFormReturnType } from '@mantine/form';
import type { Place } from '@src/types/trips';

export function PlaceSelect({
  propName,
  form,
  presetDestinations,
  label,
  description,
}: {
  propName: string;
  form: UseFormReturnType<unknown>;
  presetDestinations: Place[];
  label: string;
  description: string;
}) {
  const { t } = useTranslation();
  const formValues = form.getValues();

  // @ts-expect-error its ok
  const selectedPlace = formValues[propName];
  let selectedPlaceName = undefined;
  if (selectedPlace && typeof selectedPlace === 'object') {
    selectedPlaceName = selectedPlace.name;
  } else {
    selectedPlaceName = selectedPlace;
  }

  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Place[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [fieldValue, setFieldValue] = useState<string | undefined>(selectedPlaceName);
  const combobox = useCombobox({ defaultOpened: false });
  const dropdownRef = useClickOutside(() => combobox.closeDropdown());

  useEffect(() => {
    // handleSearch(search, page);
    let outdated = false;
    setLoading(true);
    if (search.trim() !== '') {
      searchPlaces(search, page).then(({ items, more }) => {
        // Answers can come in another order than the letters were typed
        if (outdated) return;
        setSearchResults(items);
        setHasNextPage(more);
      });
    } else {
      setSearchResults([]);
    }
    setLoading(false);
    return () => {
      outdated = true;
    };
  }, [search, page]);

  const options = searchResults.map((item) => <PlaceOption place={item} typed={search} key={item.id} />);
  const destinationOptions = presetDestinations.map((item) => <PlaceOption place={item} key={item.id} />);

  const handleValueSelect = (val: string) => {
    if (val === 'create_new') {
      const updatedValues = { id: `create_new_${nanoid()}`, name: search };
      setFieldValue(updatedValues.name);
      form.setFieldValue(propName, updatedValues);
    } else {
      const selection = [...searchResults, ...presetDestinations].find((item) => item.id === val);
      if (selection) {
        // The names it was found by are only for the search
        const { translations: _, ...place } = selection;
        setFieldValue(place.name);
        form.setFieldValue(propName, place);
      }
    }
    combobox.closeDropdown();
  };

  return (
    <Combobox store={combobox} onOptionSubmit={handleValueSelect} size={'md'}>
      <Combobox.Target>
        <TextInput
          defaultValue={fieldValue}
          label={label}
          description={description}
          withAsterisk
          required
          onClick={() => combobox.toggleDropdown()}
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            setPage(1);
          }}
        />
      </Combobox.Target>
      <Combobox.Dropdown ref={dropdownRef}>
        <Combobox.Options mah={300} style={{ overflowY: 'auto' }}>
          <Combobox.Group label={t('destinations', 'Destinations')}>{destinationOptions}</Combobox.Group>
          {!loading && search.length > 0 && searchResults.length === 0 && (
            <Combobox.Group label={t('create_new_entry', 'Create New Entry')}>
              <Combobox.Option value={'create_new'} key={'create_new'}>
                <Group gap={'xs'}>
                  <Text size={'sm'} fw={500}>
                    {search}
                  </Text>
                </Group>
              </Combobox.Option>
            </Combobox.Group>
          )}
          {!loading && options.length > 0 && (
            <Combobox.Group label={t('search_results', 'Search Results')}>
              {options}
              {hasNextPage && (
                <Anchor p={'sm'} size={'md'} onClick={() => setPage(page + 1)}>
                  {t('load_more_results', 'Load more results')}
                </Anchor>
              )}
            </Combobox.Group>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
