import { IconActivity, IconBed, IconCar, IconParking } from '@tabler/icons-react';

import { buildMarkerIcon } from '@src/components/maps/markerIcons.ts';
import { typeIcons as lodgingIcons } from '@src/components/trip/lodging/typeIcons.ts';
import { typeIcons as transportationIcons } from '@src/components/trip/transportation/typeIcons.ts';

import type { TripMapEntry, TripMapEntryType, TripMapRole } from '@src/components/trip/map/tripMapData.ts';
import type { Icon } from '@tabler/icons-react';

export const ENTRY_COLORS: Record<TripMapEntryType, string> = {
  transportation: '#1c7ed6',
  lodging: '#7048e8',
  activity: '#0ca678',
};

// The far end of a journey is a shade darker, so the direction reads at a glance
const DESTINATION_COLOR = '#1864ab';

export const iconForEntry = (entry: Pick<TripMapEntry, 'entryType' | 'kind'>): Icon => {
  if (entry.entryType === 'transportation') {
    if (entry.kind === 'rental_car') return IconCar;
    if (entry.kind === 'parking') return IconParking;
    return transportationIcons[entry.kind as keyof typeof transportationIcons] || IconCar;
  }
  if (entry.entryType === 'lodging') {
    return lodgingIcons[entry.kind as keyof typeof lodgingIcons] || IconBed;
  }
  return IconActivity;
};

export const markerIconFor = (entry: Pick<TripMapEntry, 'entryType' | 'kind' | 'name'> & { role: TripMapRole }) =>
  buildMarkerIcon({
    key: `${entry.entryType}-${entry.kind}`,
    icon: iconForEntry(entry),
    color: entry.role === 'destination' ? DESTINATION_COLOR : ENTRY_COLORS[entry.entryType],
    className: `surmai-map-marker-${entry.entryType} surmai-map-marker-${entry.role}`,
    title: entry.name,
  });
