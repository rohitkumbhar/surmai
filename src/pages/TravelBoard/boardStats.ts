import dayjs from 'dayjs';

import { arrivalZone, departureZone } from '@src/lib/bookingZones.ts';
import { countryCodeFor } from '@src/lib/countries.ts';
import { cruiseOf } from '@src/lib/cruise.ts';
import { fromStored } from '@src/lib/localTime.ts';
import { countNights, travelMinutes } from '@src/lib/time.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { Activity, Lodging, Place, Transportation, Trip } from '@src/types/trips.ts';

/** The Earth's circumference at the equator, to say how far "around the world" a year's flights went. */
export const EARTH_KM = 40075;

type LatLng = { lat: number; lng: number };

// A place saved without a location has blank coordinates, which are not 0°, 0°
const coordinates = (place: unknown): LatLng | undefined => {
  if (!place || typeof place !== 'object') return undefined;
  const { latitude, longitude } = place as { latitude?: string | number; longitude?: string | number };
  if (
    latitude === undefined ||
    longitude === undefined ||
    `${latitude}`.trim() === '' ||
    `${longitude}`.trim() === ''
  ) {
    return undefined;
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
};

/** The great-circle distance between two points, in kilometres. */
export const distanceKm = (a: LatLng, b: LatLng) => {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};

export type Airport = LatLng & { code: string; name: string };

export type FlightRoute = { from: Airport; to: Airport; flights: number; km: number };

const airport = (place: unknown, fallback: string): Airport | undefined => {
  const at = coordinates(place);
  if (!at) return undefined;
  const { iataCode, name } = place as { iataCode?: string; name?: string };
  return { ...at, code: iataCode || fallback, name: name || iataCode || fallback };
};

/**
 * The flights with both airports known, as routes: one per pair of airports,
 * either way, with how many flights took it. Flights saved before the airport
 * list, without coordinates, are left out and counted apart.
 */
export const flightRoutes = (transportations: Transportation[]) => {
  const routes = new Map<string, FlightRoute>();
  let unknown = 0;
  let km = 0;
  transportations
    .filter((entry) => entry.type === 'flight')
    .forEach((flight) => {
      const from = airport(flight.metadata?.origin, flight.origin);
      const to = airport(flight.metadata?.destination, flight.destination);
      if (!from || !to) {
        unknown++;
        return;
      }
      const distance = distanceKm(from, to);
      km += distance;
      const key = [from.code, to.code].sort().join('-');
      const route = routes.get(key);
      if (route) route.flights++;
      else routes.set(key, { from, to, flights: 1, km: distance });
    });
  return { routes: [...routes.values()], km, unknown };
};

/** Every day spent on a trip, once, however the trips overlap, as YYYY-MM-DD. */
export const daysAway = (trips: Trip[], within?: { from: dayjs.Dayjs; to: dayjs.Dayjs }) => {
  const days = new Set<string>();
  trips.forEach((trip) =>
    tripDays(trip).forEach((day) => {
      if (within && (day.isBefore(within.from, 'day') || !day.isBefore(within.to, 'day'))) return;
      days.add(day.format('YYYY-MM-DD'));
    })
  );
  return days;
};

/** How many of those days fall in each month of a year, January first. */
export const daysPerMonth = (days: Set<string>, year: number) => {
  const months = Array<number>(12).fill(0);
  days.forEach((day) => {
    if (Number(day.slice(0, 4)) === year) months[Number(day.slice(5, 7)) - 1]++;
  });
  return months;
};

/** Trips and days away in each year, oldest first. A trip counts in the year it starts. */
export const perYear = (trips: Trip[]) => {
  const years = new Map<number, { year: number; trips: number; days: number }>();
  trips.forEach((trip) => {
    const year = dayjs(trip.startDate).year();
    const entry = years.get(year) || { year, trips: 0, days: 0 };
    entry.trips++;
    entry.days += tripDays(trip).length;
    years.set(year, entry);
  });
  return [...years.values()].sort((a, b) => a.year - b.year);
};

export type CountryVisit = { key: string; code?: string; name: string; days: number; trips: number; places: string[] };

/** What was booked on the trips, which tells where people were on which day. */
export type Bookings = { transportations?: Transportation[]; lodgings?: Lodging[]; activities?: Activity[] };

const countryKey = (name: string | undefined) => countryCodeFor(name) || name?.trim().toLowerCase() || undefined;

const dayOf = (time: string | undefined) => (time ? dayjs(time).format('YYYY-MM-DD') : '');

/**
 * How many days of a trip were spent in each of its countries. A day counts for
 * a country when a stay, an activity, a cruise's port or either end of a journey
 * is there, so a travel day counts for both. Days with nothing on them count
 * when the days before and after are in the same country, and for none otherwise
 * or on a cruise. All the days of a trip to one country are spent there.
 */
const daysPerCountry = (trip: Trip, countries: Set<string>, bookings: Bookings) => {
  const days = tripDays(trip).map((day) => ({ day: day.format('YYYY-MM-DD'), in: new Set<string>() }));
  if (countries.size === 1) {
    return new Map([...countries].map((key) => [key, days.length]));
  }

  const wasIn = (place: { countryName?: string; countryCode?: string } | undefined, from: string, to = from) => {
    // Airports have the code of their country instead of its name
    const key = countryKey(place?.countryName) || place?.countryCode;
    if (!key || !from || !countries.has(key)) return;
    days.filter(({ day }) => day >= from && day <= to).forEach((entry) => entry.in.add(key));
  };
  const ofTrip = <T extends { trip: string }>(entries: T[] = []) => entries.filter((entry) => entry.trip === trip.id);
  ofTrip(bookings.lodgings).forEach(({ metadata, startDate, endDate }) =>
    wasIn(metadata?.place, dayOf(startDate), dayOf(endDate))
  );
  ofTrip(bookings.activities).forEach(({ metadata, startDate }) => wasIn(metadata?.place, dayOf(startDate)));
  const onCruise = new Set<string>();
  ofTrip(bookings.transportations).forEach((entry) => {
    const [from, to] = [dayOf(entry.departureTime), dayOf(entry.arrivalTime)];
    wasIn(entry.metadata?.origin, from);
    wasIn(entry.metadata?.destination, to);
    const cruise = cruiseOf(entry);
    if (!cruise) return;
    days.filter(({ day }) => day > from && day < to).forEach(({ day }) => onCruise.add(day));
    cruise.portCalls.forEach(({ place, arrival, allAboard }) =>
      wasIn(place, dayOf(fromStored(arrival)), dayOf(fromStored(allAboard || arrival)))
    );
  });

  let last = -1;
  days.forEach((entry, index) => {
    if (entry.in.size === 0) return;
    const before = days[last]?.in;
    const same = [...entry.in].filter((key) => before?.has(key));
    const gaps = days.slice(last + 1, index).filter(({ day }) => !onCruise.has(day));
    gaps.forEach((gap) => same.forEach((key) => gap.in.add(key)));
    last = index;
  });
  return new Map([...countries].map((key) => [key, days.filter((entry) => entry.in.has(key)).length]));
};

/**
 * The countries the trips went to, most days first. Without anything booked
 * that says which days were spent in which, a trip to several countries counts
 * for each of them, but its days for none.
 */
export const countriesOf = (trips: Trip[], bookings: Bookings = {}) => {
  const countries = new Map<string, CountryVisit>();
  trips.forEach((trip) => {
    const inTrip = new Set<string>();
    (trip.destinations || []).forEach((destination) => {
      const name = destination.countryName?.trim();
      const key = countryKey(name);
      if (!name || !key) return;
      const country = countries.get(key) || { key, code: countryCodeFor(name), name, days: 0, trips: 0, places: [] };
      if (!inTrip.has(key)) {
        country.trips++;
        inTrip.add(key);
      }
      if (destination.name && !country.places.includes(destination.name)) country.places.push(destination.name);
      countries.set(key, country);
    });
    daysPerCountry(trip, inTrip, bookings).forEach((days, key) => {
      countries.get(key)!.days += days;
    });
  });
  return [...countries.values()].sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
};

/** How many of a period's countries no earlier trip went to. */
export const newCountries = (countries: CountryVisit[], earlierTrips: Trip[]) => {
  const before = new Set(countriesOf(earlierTrips).map((country) => country.key));
  return countries.filter((country) => !before.has(country.key)).length;
};

export type ModeTotal = {
  type: string;
  journeys: number;
  minutes: number;
  longest?: { from: string; to: string; minutes: number };
};

/** Time on the move by way of travel, most time first. Rentals and parking are not journeys. */
export const modesOf = (transportations: Transportation[]) => {
  const modes = new Map<string, ModeTotal>();
  transportations
    .filter((entry) => entry.type !== 'rental_car' && entry.type !== 'parking')
    .forEach((entry) => {
      const mode = modes.get(entry.type) || { type: entry.type, journeys: 0, minutes: 0 };
      mode.journeys++;
      const minutes = travelMinutes(
        entry.departureTime,
        entry.arrivalTime,
        departureZone(entry),
        arrivalZone(entry)
      );
      if (minutes > 0) {
        mode.minutes += minutes;
        if (!mode.longest || minutes > mode.longest.minutes) {
          mode.longest = { from: entry.origin, to: entry.destination, minutes };
        }
      }
      modes.set(entry.type, mode);
    });
  return [...modes.values()].sort((a, b) => b.minutes - a.minutes || b.journeys - a.journeys);
};

export type StayTotal = { type: string; stays: number; nights: number; longest?: { name: string; nights: number } };

/** Nights by kind of stay, most nights first. */
export const staysOf = (lodgings: Lodging[]) => {
  const stays = new Map<string, StayTotal>();
  lodgings.forEach((lodging) => {
    const type = lodging.type || 'other';
    const stay = stays.get(type) || { type, stays: 0, nights: 0 };
    stay.stays++;
    const nights = countNights(lodging.startDate, lodging.endDate);
    stay.nights += nights;
    if (nights > 0 && (!stay.longest || nights > stay.longest.nights)) {
      stay.longest = { name: lodging.name, nights };
    }
    stays.set(type, stay);
  });
  return [...stays.values()].sort((a, b) => b.nights - a.nights || b.stays - a.stays);
};

/**
 * What each trip cost, in the summary's currency: the converted amounts the
 * server worked out, added up by the trip each expense belongs to. An
 * expense with no exchange rate is left out, as it is from the total.
 */
export const costPerTrip = (
  expenseTrips: { id: string; trip: string }[],
  converted: Record<string, { value: number }>
) => {
  const costs = new Map<string, number>();
  expenseTrips.forEach(({ id, trip }) => {
    const cost = converted[id];
    if (cost) costs.set(trip, (costs.get(trip) || 0) + cost.value);
  });
  return costs;
};

export type MapPlace = LatLng & { id: string; name: string; trips: { id: string; name: string }[] };

/** Every destination with coordinates, once, with the trips that went there. */
export const placesOf = (trips: Trip[]) => {
  const places = new Map<string, MapPlace>();
  trips.forEach((trip) =>
    (trip.destinations || []).forEach((destination: Place) => {
      const at = coordinates(destination);
      if (!at) return;
      const place: MapPlace = places.get(destination.id) || {
        ...at,
        id: destination.id,
        name: destination.name,
        trips: [],
      };
      if (!place.trips.some((entry) => entry.id === trip.id)) place.trips.push({ id: trip.id, name: trip.name });
      places.set(destination.id, place);
    })
  );
  return [...places.values()];
};
