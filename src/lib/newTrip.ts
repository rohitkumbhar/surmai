import dayjs from 'dayjs';

import type { CreateTripForm, NewTrip } from '@src/types/trips.ts';

/**
 * The trip to create from the new-trip fields: the dates cover whole days in
 * this browser's time zone. Used by the New Trip page and the home page's
 * quick form.
 */
export const toNewTrip = (values: CreateTripForm, ownerId: string): NewTrip => {
  const { name, description, dateRange, participants, destinations, budgetAmount, budgetCurrency, travellers } = values;
  const startDate = dayjs(dayjs(dateRange[0]).startOf('day')).tz(dayjs.tz.guess());
  const endDate = dayjs(dayjs(dateRange[1]).endOf('day')).tz(dayjs.tz.guess());

  return {
    name: name,
    description: description,
    startDate: startDate.format('YYYY-MM-DDTHH:mm:ssZ'),
    endDate: endDate.format('YYYY-MM-DDTHH:mm:ssZ'),
    ownerId: ownerId,
    participants: participants?.map((p) => {
      return { name: p };
    }),
    destinations: destinations?.map((d) => {
      return {
        id: d.id,
        name: d.name,
        stateName: d.stateName,
        countryName: d.countryName,
        latitude: d.latitude,
        longitude: d.longitude,
        timezone: d.timezone,
      };
    }),
    budget: budgetAmount && budgetCurrency ? { value: budgetAmount, currency: budgetCurrency } : undefined,
    travellers: travellers || [],
  } as NewTrip;
};
