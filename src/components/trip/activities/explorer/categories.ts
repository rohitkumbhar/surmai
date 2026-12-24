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
  /** What the category can be narrowed to. Keep in step with backend/explore. */
  kinds: { value: string; labelKey: string; label: string }[];
};

const kind = (value: string, label: string) => ({ value, labelKey: `explorer_kind_${value}`, label });

export const CATEGORIES: CategoryInfo[] = [
  {
    value: 'attractions',
    labelKey: 'explorer_category_attractions',
    label: 'Attractions',
    color: '#ae3ec9',
    icon: IconBinoculars,
    kinds: [
      kind('sights', 'Sights'),
      kind('museums', 'Museums & galleries'),
      kind('history', 'Castles, ruins & monuments'),
      kind('viewpoints', 'Viewpoints'),
      kind('worship', 'Well-known churches & temples'),
      kind('animals', 'Zoos & aquariums'),
      kind('theme_parks', 'Theme & water parks'),
    ],
  },
  {
    value: 'culture',
    labelKey: 'explorer_category_culture',
    label: 'Culture',
    color: '#1c7ed6',
    icon: IconMasksTheater,
    kinds: [
      kind('theatres', 'Theatres & arts centres'),
      kind('cinemas', 'Cinemas'),
      kind('libraries', 'Libraries'),
      kind('planetariums', 'Planetariums'),
    ],
  },
  {
    value: 'outdoors',
    labelKey: 'explorer_category_outdoors',
    label: 'Parks & Nature',
    color: '#37b24d',
    icon: IconTree,
    kinds: [
      kind('national_parks', 'National parks'),
      kind('parks', 'Parks & gardens'),
      kind('reserves', 'Nature reserves'),
      kind('beaches', 'Beaches'),
      kind('peaks', 'Peaks & cliffs'),
      kind('waterfalls', 'Waterfalls'),
      kind('springs', 'Hot springs & geysers'),
      kind('caves', 'Caves'),
    ],
  },
  {
    value: 'food_drink',
    labelKey: 'explorer_category_food_drink',
    label: 'Food & Drink',
    color: '#f76707',
    icon: IconToolsKitchen2,
    kinds: [
      kind('restaurants', 'Restaurants'),
      kind('cafes', 'Cafés & ice cream'),
      kind('bars', 'Bars & pubs'),
      kind('markets', 'Markets'),
      kind('fast_food', 'Fast food'),
    ],
  },
];

export const categoryInfo = (key: string): CategoryInfo => CATEGORIES.find((c) => c.value === key) || CATEGORIES[0];

const ADDED_COLOR = '#0ca678';

export const placeMarkerIcon = (place: ExplorePlace, added: boolean, selected = false) => {
  const info = categoryInfo(place.category);
  return buildMarkerIcon({
    key: added ? 'explorer-added' : `explorer-${info.value}`,
    icon: added ? IconCheck : info.icon,
    color: added ? ADDED_COLOR : info.color,
    className: `surmai-map-marker-place-result surmai-map-marker-${info.value}${selected ? ' surmai-map-marker-selected' : ''}`,
    size: selected ? 46 : undefined,
    title: place.name,
  });
};
