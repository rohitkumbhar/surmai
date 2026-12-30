import { IconAnchor, IconBike, IconBus, IconCar, IconParking, IconPlane, IconShip, IconTrain } from '@tabler/icons-react';
import { createElement } from 'react';

import type { AddType } from '@src/components/trip/Section.tsx';
import type { TFunction } from 'i18next';

const icon = (component: typeof IconPlane) => createElement(component, { size: 15, stroke: 1.6 });

/** The kinds of transportation, in the order the add buttons show them. */
export const transportationAddTypes = (t: TFunction): AddType[] => [
  { type: 'flight', label: t('transportation_flight', 'Flight'), icon: icon(IconPlane) },
  { type: 'train', label: t('transportation_train', 'Train'), icon: icon(IconTrain) },
  { type: 'bus', label: t('transportation_bus', 'Bus'), icon: icon(IconBus) },
  { type: 'car', label: t('transportation_car_taxi', 'Car'), icon: icon(IconCar) },
  { type: 'boat', label: t('transportation_boat', 'Boat'), icon: icon(IconShip) },
  { type: 'cruise', label: t('transportation_cruise', 'Cruise'), icon: icon(IconAnchor) },
  { type: 'bike', label: t('transportation_bike', 'Bike'), icon: icon(IconBike) },
  { type: 'car_rental', label: t('transportation_rental_car', 'Car Rental'), icon: icon(IconCar), divider: true },
  { type: 'parking', label: t('transportation_parking', 'Parking'), icon: icon(IconParking) },
];
