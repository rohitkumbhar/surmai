import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import { IconAdjustments, IconMapPin, IconSearch, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CATEGORIES } from '@src/components/trip/activities/explorer/categories.ts';
import { POICard } from '@src/components/trip/activities/explorer/POICard.tsx';

import type { ExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';

export const SearchPanel = ({ state }: { state: ExplorerState }) => {
  const { t } = useTranslation();
  const [showPanel, setShowPanel] = useState(true);
  const addedCount = state.places.filter((place) => state.addedIds.has(place.id)).length;

  if (!showPanel) {
    return (
      <Paper shadow="lg" radius="md" p="xs" style={{ position: 'absolute', top: 12, left: 12, zIndex: 900 }}>
        <Stack gap="xs" align="center">
          <Tooltip label={t('explorer_show_panel', 'Show search')} position="right">
            <ActionIcon size="lg" radius="md" onClick={() => setShowPanel(true)} aria-label={t('explorer_show_panel', 'Show search')}>
              <IconAdjustments size={18} />
            </ActionIcon>
          </Tooltip>
          {addedCount > 0 && (
            <Badge size="lg" circle color="teal">
              {addedCount}
            </Badge>
          )}
        </Stack>
      </Paper>
    );
  }

  return (
    <Paper
      shadow="lg"
      radius="md"
      style={{
        position: 'absolute',
        top: 12,
        left: 12,
        bottom: 12,
        width: 'min(380px, calc(100% - 24px))',
        zIndex: 900,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: '1px solid var(--mantine-color-default-border)',
      }}
    >
      <Group p="sm" pb={0} justify="space-between">
        <Text fw={700} size="sm">
          {t('explorer_search_and_filter', 'Search & filter')}
        </Text>
        <ActionIcon variant="subtle" size="sm" onClick={() => setShowPanel(false)} aria-label={t('explorer_hide_panel', 'Hide search')}>
          <IconX size={14} />
        </ActionIcon>
      </Group>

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
        <Text fw={600} size="xs" tt="uppercase" c="dimmed" mb={8} lh={1}>
          {t('explorer_categories', 'Categories')}
        </Text>
        <SimpleGrid cols={2} spacing="xs">
          {CATEGORIES.map((category) => {
            const active = state.categories.includes(category.value);
            const CategoryIcon = category.icon;
            return (
              <Button
                key={category.value}
                fullWidth
                variant={active ? 'filled' : 'light'}
                color={category.color}
                size="compact-sm"
                aria-pressed={active}
                onClick={() => state.toggleCategory(category.value)}
                leftSection={<CategoryIcon size={15} />}
              >
                {t(category.labelKey, category.label)}
              </Button>
            );
          })}
        </SimpleGrid>
      </Box>

      <Divider />

      <ScrollArea flex={1} offsetScrollbars type="auto" px="sm" py="xs">
        <Stack gap={8}>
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

          {!state.isFetching && !state.error && state.places.length > 0 && (
            <Text size="xs" c="dimmed" fw={500}>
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
                onAdd={state.addPlace}
                onFocus={(p) => state.setFocus([p.latitude, p.longitude])}
              />
            ))}

          {!state.isFetching && !state.error && state.places.length === 0 && (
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

      <Text size="xs" c="dimmed" p="xs" ta="center" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
        {t('explorer_osm_credit', 'Places from OpenStreetMap contributors')}
      </Text>
    </Paper>
  );
};
