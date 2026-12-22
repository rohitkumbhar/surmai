import { IconBinoculars, IconCheck, IconMasksTheater, IconToolsKitchen2, IconTree } from '@tabler/icons-react';

import { buildMarkerIcon } from '@src/components/maps/markerIcons.ts';

import type { CategoryKey } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import type { ExplorePlace } from '@src/lib/api';
import type { Icon } from '@tabler/icons-react';

export type CategoryInfo = {
  value: CategoryKey;
  labelKey: string;
  label: string;
  color: string;
  icon: Icon;
};

export const CATEGORIES: CategoryInfo[] = [
  { value: 'attractions', labelKey: 'explorer_category_attractions', label: 'Attractions', color: '#ae3ec9', icon: IconBinoculars },
  { value: 'culture', labelKey: 'explorer_category_culture', label: 'Culture', color: '#1c7ed6', icon: IconMasksTheater },
  { value: 'outdoors', labelKey: 'explorer_category_outdoors', label: 'Parks & Nature', color: '#37b24d', icon: IconTree },
  { value: 'food_drink', labelKey: 'explorer_category_food_drink', label: 'Food & Drink', color: '#f76707', icon: IconToolsKitchen2 },
];

export const categoryInfo = (key: string): CategoryInfo => CATEGORIES.find((c) => c.value === key) || CATEGORIES[0];

const ADDED_COLOR = '#0ca678';

export const placeMarkerIcon = (place: ExplorePlace, added: boolean) => {
  const info = categoryInfo(place.category);
  return buildMarkerIcon({
    key: added ? 'explorer-added' : `explorer-${info.value}`,
    icon: added ? IconCheck : info.icon,
    color: added ? ADDED_COLOR : info.color,
    className: `surmai-map-marker-place-result surmai-map-marker-${info.value}`,
    title: place.name,
  });
};
