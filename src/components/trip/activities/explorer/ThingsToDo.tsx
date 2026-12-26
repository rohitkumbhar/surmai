import {
  ActionIcon,
  Alert,
  Box,
  Group,
  Loader,
  MultiSelect,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  UnstyledButton,
} from '@mantine/core';
import { IconSearch, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/activities/explorer/Explorer.module.css';
import { POICard } from '@src/components/trip/activities/explorer/POICard.tsx';

import type { ExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import type { ExplorePlace } from '@src/lib/api';

/** Things to do around a destination: what to look for, and what was found. */
export const ThingsToDo = ({ state, onSelect }: { state: ExplorerState; onSelect: (place: ExplorePlace) => void }) => {
  const { t } = useTranslation();

  return (
    <div>
      <Box>
        <TextInput
          aria-label={t('explorer_search_name', 'Search by name')}
          placeholder={t('explorer_search_name', 'Search by name')}
          leftSection={<IconSearch size={16} />}
          size="sm"
          value={state.nameInput}
          maxLength={64}
          onChange={(e) => state.setNameInput(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') state.searchByName();
          }}
          rightSection={
            state.name ? (
              <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t('explorer_clear_search', 'Clear')}
                onClick={() => {
                  state.setNameInput('');
                  state.searchByName();
                }}
              >
                <IconX size={14} />
              </ActionIcon>
            ) : undefined
          }
        />
      </Box>

      <Box mt="xs">
        <div className={classes.categories}>
          {state.offered.map((category) => {
            const active = state.categories.includes(category.value);
            const CategoryIcon = category.icon;
            return (
              <UnstyledButton
                key={category.value}
                className={classes.category}
                aria-pressed={active}
                onClick={() => state.toggleCategory(category.value)}
              >
                <CategoryIcon size={15} color={active ? category.color : 'var(--mantine-color-dimmed)'} />
                {t(category.labelKey, category.label)}
              </UnstyledButton>
            );
          })}
        </div>
        {state.active.length > 0 && (
          <MultiSelect
            mt="xs"
            size="sm"
            aria-label={t('explorer_narrow', 'Only show')}
            placeholder={
              state.kinds.length ? undefined : t('explorer_narrow_placeholder', 'Only show… museums, beaches')
            }
            data={state.active.map((category) => ({
              group: t(category.labelKey, category.label),
              items: category.kinds.map((kind) => ({ value: kind.value, label: t(kind.labelKey, kind.label) })),
            }))}
            value={state.kinds}
            onChange={state.setKinds}
            clearable
            searchable
            hidePickedOptions
            comboboxProps={{ zIndex: 1100 }}
          />
        )}
      </Box>

      <Stack gap={0} mt="xs">
        {state.isFetching && (
          <Stack align="center" py="xl" gap="sm">
            <Loader size="md" type="dots" />
            <Text size="sm" c="dimmed">
              {t('explorer_loading', 'Looking for places…')}
            </Text>
          </Stack>
        )}

        {!state.isFetching && state.error && (
          <Alert color="red" variant="light" title={t('explorer_error', 'Could not load places')}>
            {t('explorer_error_desc', 'The places service did not answer. Try again in a moment.')}
          </Alert>
        )}

        {!state.isFetching && state.preparing && !state.failing && (
          <Group gap="xs" py="xs" wrap="nowrap" role="status">
            <Loader size="xs" />
            <Text size="sm" c="dimmed">
              {state.destination && !state.movedAway
                ? t('explorer_preparing', 'Getting places for {{name}}…', { name: state.destination.name })
                : t('explorer_preparing_area', 'Getting places for this area…')}
            </Text>
          </Group>
        )}

        {!state.isFetching && state.failing && (
          <Alert color="orange" variant="light" title={t('explorer_failing', 'Places are not here yet')}>
            {t('explorer_failing_desc', 'The places server is not answering. Surmai keeps trying.')}
          </Alert>
        )}

        {!state.isFetching && state.uncovered && (
          <Alert color="yellow" variant="light" title={t('explorer_uncovered', 'No places for this area')}>
            {t(
              'explorer_uncovered_desc',
              'The Gazetteer this server uses does not cover it. An administrator can add the area there.'
            )}
          </Alert>
        )}

        {!state.isFetching && !state.error && state.places.length > 0 && (
          <Text size="xs" c="dimmed" fw={500} mb={2}>
            {t('explorer_results_count', '{{count}} places', { count: state.places.length })}
          </Text>
        )}

        {!state.isFetching &&
          state.places.map((place) => (
            <POICard
              key={place.id}
              place={place}
              isAdded={state.addedIds.has(place.id)}
              isSaving={state.savingId === place.id}
              isSelected={state.selection?.place.id === place.id}
              onAdd={state.addPlace}
              onSelect={onSelect}
            />
          ))}

        {!state.isFetching && !state.error && !state.preparing && !state.uncovered && state.places.length === 0 && (
          <Stack align="center" py="xl" gap="sm">
            <ThemeIcon size={48} radius="xl" variant="light" color="gray">
              <IconSearch size={24} />
            </ThemeIcon>
            <Text ta="center" c="dimmed" size="sm">
              {t('explorer_no_results', 'No places found')}
            </Text>
            <Text ta="center" c="dimmed" size="xs">
              {t('explorer_try_different', 'Try another category, or move the map and search that area')}
            </Text>
          </Stack>
        )}
      </Stack>

      <div className={classes.credit}>{t('explorer_osm_credit', 'Places from OpenStreetMap contributors')}</div>
    </div>
  );
};
