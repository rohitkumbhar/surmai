import { ActionIcon, Badge, Card, Group, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { categoryInfo } from '@src/components/trip/activities/explorer/categories.ts';
import { humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';

import type { ExplorePlace } from '@src/lib/api';

export const POICard = ({
  place,
  isAdded,
  isSaving,
  onAdd,
  onFocus,
}: {
  place: ExplorePlace;
  isAdded: boolean;
  isSaving: boolean;
  onAdd: (place: ExplorePlace) => void;
  onFocus: (place: ExplorePlace) => void;
}) => {
  const { t } = useTranslation();
  const info = categoryInfo(place.category);
  const addLabel = isAdded ? t('explorer_added', 'Added to the trip') : t('explorer_add_to_trip', 'Add to trip');

  return (
    <Card
      withBorder
      padding="sm"
      radius="md"
      data-testid="explorer-result"
      style={{ borderColor: isAdded ? 'var(--mantine-color-teal-4)' : undefined }}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <UnstyledButton onClick={() => onFocus(place)} style={{ flex: 1, minWidth: 0 }}>
          <Stack gap={4}>
            <Text fw={600} size="sm" lineClamp={1}>
              {place.name}
            </Text>
            <Badge size="xs" variant="light" color={info.color} radius="sm" style={{ alignSelf: 'flex-start' }}>
              {humanizeKind(place.kind) || t(info.labelKey, info.label)}
            </Badge>
            {place.address && (
              <Text size="xs" c="dimmed" lineClamp={1}>
                {place.address}
              </Text>
            )}
          </Stack>
        </UnstyledButton>
        <Tooltip label={addLabel}>
          <ActionIcon
            variant={isAdded ? 'filled' : 'light'}
            color={isAdded ? 'teal' : info.color}
            size="lg"
            radius="md"
            aria-label={`${addLabel}: ${place.name}`}
            onClick={() => !isAdded && onAdd(place)}
            loading={isSaving}
            disabled={isAdded}
          >
            {isAdded ? <IconCheck size={18} /> : <IconPlus size={18} />}
          </ActionIcon>
        </Tooltip>
      </Group>
    </Card>
  );
};
