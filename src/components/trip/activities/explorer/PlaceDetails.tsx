import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { cuisines } from '@src/components/trip/activities/explorer/explorerHelpers.ts';

import type { ExplorePlace } from '@src/lib/api';

/** What helps to decide on a place: the food, what it costs to get in, and who can. Often nobody noted it. */
export const PlaceDetails = ({ place }: { place: ExplorePlace }) => {
  const { t } = useTranslation();

  const food = [
    cuisines(place),
    place.vegetarian === 'only' && place.vegan !== 'only' && t('explorer_vegetarian', 'Vegetarian'),
    place.vegetarian === 'yes' && place.vegan !== 'only' && t('explorer_vegetarian_options', 'Vegetarian options'),
    place.vegan === 'only' && t('explorer_vegan', 'Vegan'),
    place.vegan === 'yes' && t('explorer_vegan_options', 'Vegan options'),
  ].filter(Boolean);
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

  const lines = [food.join(' · '), [entry, wheelchair].filter(Boolean).join(' · ')].filter(Boolean);
  return lines.map((line) => (
    <Text key={line} size="xs" component="div">
      {line}
    </Text>
  ));
};
