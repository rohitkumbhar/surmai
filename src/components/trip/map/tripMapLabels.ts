import type { TripMapEntry, TripMapRole, UnplacedEntry } from '@src/components/trip/map/tripMapData.ts';
import type { TFunction } from 'i18next';

const transportationKindKeys: Record<string, [string, string]> = {
  flight: ['transportation_flight', 'Flight'],
  train: ['transportation_train', 'Train'],
  bus: ['transportation_bus', 'Bus'],
  boat: ['transportation_boat', 'Boat'],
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
