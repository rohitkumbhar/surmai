import dayjs from 'dayjs';

import { monthDayFormat } from '@src/lib/dateLanguage.ts';
import { formatTime } from '@src/lib/time.ts';

import type { TripMapEntry, TripMapRole, UnplacedEntry } from '@src/components/trip/map/tripMapData.ts';
import type { TripStop } from '@src/components/trip/map/tripStops.ts';
import type { User } from '@src/types/auth.ts';
import type { TFunction } from 'i18next';

const transportationKindKeys: Record<string, [string, string]> = {
  flight: ['transportation_flight', 'Flight'],
  train: ['transportation_train', 'Train'],
  bus: ['transportation_bus', 'Bus'],
  boat: ['transportation_boat', 'Boat'],
  cruise: ['transportation_cruise', 'Cruise'],
  car: ['transportation_car_taxi', 'Car'],
  bike: ['transportation_bike', 'Bike'],
  rental_car: ['transportation_car_rental', 'Car Rental'],
  parking: ['transportation_parking', 'Parking'],
};

const lodgingKindKeys: Record<string, [string, string]> = {
  hotel: ['lodging_hotel', 'Hotel'],
  home: ['lodging_home', 'Home'],
  vacation_rental: ['lodging_vacation_rental', 'Rental'],
  camp_site: ['lodging_camp_site', 'Camp Site'],
};

export const kindLabel = (t: TFunction, entry: Pick<TripMapEntry, 'entryType' | 'kind'>): string => {
  const keys =
    entry.entryType === 'transportation'
      ? transportationKindKeys[entry.kind]
      : entry.entryType === 'lodging'
        ? lodgingKindKeys[entry.kind]
        : (['trip_map_activity', 'Activity'] as [string, string]);
  return keys ? t(keys[0], keys[1]) : entry.kind;
};

export const roleLabel = (t: TFunction, role: TripMapRole): string | undefined => {
  if (role === 'origin') return t('trip_map_departs_from', 'Departs from');
  if (role === 'destination') return t('trip_map_arrives_at', 'Arrives at');
  return undefined;
};

export const missingLabel = (t: TFunction, entry: UnplacedEntry): string => {
  if (entry.missing === 'origin') return t('trip_map_missing_origin', 'Departure place has no coordinates');
  if (entry.missing === 'destination') return t('trip_map_missing_destination', 'Arrival place has no coordinates');
  return t('trip_map_missing_place', 'No place with coordinates');
};

/** The name of an entry in the list of what is not on the map; for a cruise, with the port and its part in the cruise. */
export const unplacedName = (t: TFunction, entry: UnplacedEntry): string => {
  const { port } = entry;
  if (!port) return entry.name;
  const values = { ship: entry.name, port: port.name };
  if (port.role === 'embarkation') return t('trip_map_embarkation_port', '{{ship}}: {{port}} (embarkation)', values);
  if (port.role === 'disembarkation') {
    return t('trip_map_disembarkation_port', '{{ship}}: {{port}} (disembarkation)', values);
  }
  return t('trip_map_port_call', '{{ship}}: {{port}}', values);
};

/** A day as the route shows it, such as Mon, Feb 8 */
const dayOf = (time: string) => `${dayjs(time).format('ddd')}, ${dayjs(time).format(monthDayFormat())}`;

/**
 * When a cruise is at a stop, in ship time, one line each in order: the day it sets sail and when, and each day it
 * calls there, from its arrival to all aboard, such as "Mon, Feb 8 · 8:00 AM – 5:00 PM". None at a stop no cruise
 * goes to.
 */
export const cruiseTimesAt = (t: TFunction, stop: Pick<TripStop, 'entries' | 'departures'>, user?: User): string[] => {
  const departures = stop.departures
    .filter((departure) => departure.startTime)
    .map((departure) => {
      const at = departure.startTime!;
      return {
        at,
        text: t('trip_map_cruise_departs', '{{day}} · Departs {{time}}', { day: dayOf(at), time: formatTime(at, user) }),
      };
    });
  const calls = stop.entries
    .filter((entry) => entry.entryType === 'transportation' && entry.kind === 'cruise' && entry.startTime)
    .map(({ startTime, endTime }) => {
      const [arrival, allAboard] = [startTime!, endTime];
      const values = { day: dayOf(arrival), from: formatTime(arrival, user) };
      if (!allAboard) {
        return { at: arrival, text: t('trip_map_port_call_arrives', '{{day}} · {{from}}', values) };
      }
      const to = formatTime(allAboard, user);
      const text = dayjs(allAboard).isSame(arrival, 'day')
        ? t('trip_map_port_call_times', '{{day}} · {{from}} – {{to}}', { ...values, to })
        : t('trip_map_port_call_overnight', '{{day}} · {{from}} – {{endDay}} · {{to}}', {
            ...values,
            endDay: dayOf(allAboard),
            to,
          });
      return { at: arrival, text };
    });
  return [...departures, ...calls].sort((a, b) => a.at.localeCompare(b.at)).map(({ text }) => text);
};
