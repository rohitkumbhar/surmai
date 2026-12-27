import { ActionIcon, Badge, Group, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { categoryInfo } from '@src/components/trip/activities/explorer/categories.ts';
import classes from '@src/components/trip/activities/explorer/Explorer.module.css';
import { cuisines, humanizeKind, otherName } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { showInList } from '@src/components/trip/activities/explorer/mapView.ts';

import type { ExplorePlace } from '@src/lib/api';

export const POICard = ({
  place,
  isAdded,
  isSaving,
  isSelected,
  onAdd,
  onSelect,
}: {
  place: ExplorePlace;
  isAdded: boolean;
  isSaving: boolean;
  isSelected: boolean;
  onAdd: (place: ExplorePlace) => void;
  onSelect: (place: ExplorePlace) => void;
}) => {
  const { t, i18n } = useTranslation();
  const info = categoryInfo(place.category);
  const also = otherName(place, i18n.language);
  const about = [cuisines(place), place.address].filter(Boolean).join(' · ');
  const addLabel = isAdded ? t('explorer_added', 'Added to the trip') : t('explorer_add_to_trip', 'Add to trip');

  // One picked on the map may be far down the list
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isSelected && card.current) {
      showInList(card.current);
    }
  }, [isSelected]);

  return (
    <div ref={card} className={classes.result} data-selected={isSelected || undefined} data-testid="explorer-result">
      <UnstyledButton onClick={() => onSelect(place)} aria-pressed={isSelected} className={classes.resultText}>
        <Text className={classes.resultName} lineClamp={1}>
          {place.name}
        </Text>
        {also && (
          <Text size="xs" lineClamp={1}>
            {also}
          </Text>
        )}
        <Group gap={6} wrap="nowrap" mt={2}>
          <Badge size="xs" variant="light" color={info.color} style={{ flex: 'none' }}>
            {humanizeKind(place.kind) || t(info.labelKey, info.label)}
          </Badge>
          {about && (
            <Text size="xs" c="dimmed" lineClamp={1}>
              {about}
            </Text>
          )}
        </Group>
      </UnstyledButton>
      <Tooltip label={addLabel}>
        <ActionIcon
          variant="light"
          size="lg"
          radius="md"
          className={isAdded ? classes.added : undefined}
          aria-label={`${addLabel}: ${place.name}`}
          onClick={() => !isAdded && onAdd(place)}
          loading={isSaving}
          disabled={isAdded}
        >
          {isAdded ? <IconCheck size={18} /> : <IconPlus size={18} />}
        </ActionIcon>
      </Tooltip>
    </div>
  );
};
