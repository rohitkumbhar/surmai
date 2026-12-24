import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Group,
  Loader,
  MultiSelect,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconAdjustments, IconMapPin, IconSearch, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/activities/explorer/Explorer.module.css';
import { POICard } from '@src/components/trip/activities/explorer/POICard.tsx';
import { useBottomSheet } from '@src/components/trip/activities/explorer/useBottomSheet.ts';

import type { ExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';

export const SearchPanel = ({ state }: { state: ExplorerState }) => {
  const { t } = useTranslation();
  const [showPanel, setShowPanel] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  const sheet = useBottomSheet(panel);
  const addedCount = state.places.filter((place) => state.addedIds.has(place.id)).length;

  if (!showPanel) {
    return (
      <div className={classes.reopen}>
        <Stack gap="xs" align="center">
          <Tooltip label={t('explorer_show_panel', 'Show search')} position="right">
            <ActionIcon
              size="lg"
              radius="md"
              variant="light"
              onClick={() => setShowPanel(true)}
              aria-label={t('explorer_show_panel', 'Show search')}
            >
              <IconAdjustments size={18} />
            </ActionIcon>
          </Tooltip>
          {addedCount > 0 && (
            <Badge size="lg" circle>
              {addedCount}
            </Badge>
          )}
        </Stack>
      </div>
    );
  }

  return (
    <div ref={panel} className={classes.panel} data-explorer-panel>
      <div className={classes.sheetHeader} {...sheet.dragProps}>
        <UnstyledButton
          className={classes.grabber}
          data-sheet-handle
          aria-expanded={sheet.size === 'full'}
          aria-label={
            sheet.size === 'full'
              ? t('explorer_sheet_less', 'Show more map')
              : t('explorer_sheet_more', 'Show more results')
          }
          onClick={sheet.toggle}
        />
        <Group p="sm" pb={0} justify="space-between">
          <Text fw={700} size="sm">
            {t('explorer_search_and_filter', 'Search & filter')}
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => setShowPanel(false)}
            aria-label={t('explorer_hide_panel', 'Hide search')}
          >
            <IconX size={14} />
          </ActionIcon>
        </Group>
      </div>

      {state.destinations.length > 1 && (
        <Box p="sm" pb={0}>
          <Select
            label={t('explorer_destination', 'Destination')}
            data={state.destinations.map((d) => ({ value: d.id, label: d.name }))}
            value={state.destination?.id ?? null}
            onChange={state.changeDestination}
            allowDeselect={false}
            leftSection={<IconMapPin size={16} />}
            size="sm"
          />
        </Box>
      )}

      <Box p="sm" pb={0}>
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

      <Box p="sm">
        <div className={classes.sectionLabel}>{t('explorer_categories', 'Categories')}</div>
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

      <ScrollArea flex={1} offsetScrollbars type="auto" px="sm" py="xs" className={classes.results}>
        <Stack gap={0}>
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
                onSelect={(p) => {
                  // The map has to show for the place to be seen on it
                  if (sheet.size === 'full') {
                    sheet.goTo('half');
                  }
                  state.select(p, 'list');
                }}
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
      </ScrollArea>

      <div className={classes.credit}>{t('explorer_osm_credit', 'Places from OpenStreetMap contributors')}</div>
    </div>
  );
};
