import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { categoryInfo } from '@src/components/trip/activities/explorer/categories.ts';
import { cuisines, humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';

import type { ExplorePlace } from '@src/lib/api';

/** What a place is, and what there is to eat, such as "Fast food (Burger, American) · Vegan options" */
export const PlaceKind = ({ place }: { place: ExplorePlace }) => {
  const { t } = useTranslation();
  const { labelKey, label } = categoryInfo(place.category);
  const kind = humanizeKind(place.kind) || t(labelKey, label);
  const food = cuisines(place);
  return [
    food ? `${kind} (${food})` : kind,
    place.vegetarian === 'only' && place.vegan !== 'only' && t('explorer_vegetarian', 'Vegetarian'),
    place.vegetarian === 'yes' && place.vegan !== 'only' && t('explorer_vegetarian_options', 'Vegetarian options'),
    place.vegan === 'only' && t('explorer_vegan', 'Vegan'),
    place.vegan === 'yes' && t('explorer_vegan_options', 'Vegan options'),
  ]
    .filter(Boolean)
    .join(' · ');
};

/** What it costs to get in, and who can. Often nobody noted it. */
export const PlaceDetails = ({ place }: { place: ExplorePlace }) => {
  const { t } = useTranslation();

  const entry = {
    yes: place.charge
      ? t('explorer_entry_fee_amount', 'Entry fee: {{amount}}', { amount: place.charge })
      : t('explorer_entry_fee', 'Entry fee'),
    no: t('explorer_free_entry', 'Free entry'),
    donation: t('explorer_donation', 'Entry by donation'),
    unknown: '',
  }[place.fee || (place.charge ? 'yes' : 'unknown')];
  const wheelchair = {
    yes: t('explorer_wheelchair_yes', 'Wheelchair accessible'),
    limited: t('explorer_wheelchair_limited', 'Partly wheelchair accessible'),
    no: t('explorer_wheelchair_no', 'Not wheelchair accessible'),
    unknown: '',
  }[place.wheelchair || 'unknown'];

  const line = [entry, wheelchair].filter(Boolean).join(' · ');
  return line ? (
    <Text size="xs" component="div">
      {line}
    </Text>
  ) : null;
};
