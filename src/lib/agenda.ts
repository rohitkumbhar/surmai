import dayjs from 'dayjs';

import { departureZone, stayZone } from '@src/lib/bookingZones.ts';
import { instant } from '@src/lib/localTime.ts';
import { PASSPORT_VALIDITY_MONTHS, travelPassport } from '@src/lib/passports.ts';
import { dueTodos } from '@src/lib/tripLists.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { Activity, Lodging, Transportation, TravellerProfile, Trip, TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export type AgendaKind = 'flight' | 'transportation' | 'check_in' | 'check_out' | 'activity';

/** One thing that happens at a point in time during a trip. */
export type AgendaEvent = {
  id: string;
  kind: AgendaKind;
  trip: Trip;
  /** The moment it happens, for countdowns and ordering */
  at: Dayjs;
  /** The time on the clock where it happens, as the entry was saved */
  localTime: string;
  /** The calendar day it falls on, where it happens */
  day: string;
  transportation?: Transportation;
  lodging?: Lodging;
  activity?: Activity;
};

export type TripEntries = {
  trip: Trip;
  transportations?: Transportation[];
  lodgings?: Lodging[];
  activities?: Activity[];
  listItems?: TripListItem[];
};

// Entries are saved as the time on the clock where they happen. With the time
// zone there it is a moment; without one, this browser's zone is assumed.
const momentOf = (localTime: string, timezone?: string) => instant(localTime, timezone) || dayjs(localTime);

const event = (
  kind: AgendaKind,
  id: string,
  trip: Trip,
  localTime: string | undefined,
  timezone: string | undefined,
  entry: Partial<Pick<AgendaEvent, 'transportation' | 'lodging' | 'activity'>>
): AgendaEvent | undefined => {
  if (!localTime || !dayjs(localTime).isValid()) {
    return undefined;
  }
  return {
    id,
    kind,
    trip,
    at: momentOf(localTime, timezone),
    localTime,
    day: dayjs(localTime).format('YYYY-MM-DD'),
    ...entry,
  };
};

/** Tells a trip from one place to another from a car that is rented or parked, often for days. */
const isJourney = ({ type }: Transportation) => type !== 'parking' && type !== 'rental_car';

/** People who set off later than this in the morning slept somewhere first. */
const SMALL_HOURS_END = 4;

/**
 * Whether the night starting on a day is spent travelling, such as on a
 * red-eye, a sleeper train or a ferry, and needs no bed. The assistant's trip
 * check has the same rule (onBoard in backend/mcpserver/check.go).
 */
const nightOnBoard = (entry: Transportation, night: Dayjs) => {
  if (!isJourney(entry) || !entry.departureTime || !entry.arrivalTime) return false;
  const departure = dayjs(entry.departureTime);
  const arrival = dayjs(entry.arrivalTime);
  const midnight = night.add(1, 'day').startOf('day');
  if (departure.isBefore(midnight)) {
    // Nobody sleeps in a car or on a bike for days: a longer drive has stops
    const firstNightOnly = entry.type === 'car' || entry.type === 'bike';
    return !arrival.isBefore(midnight) && (!firstNightOnly || departure.isSame(night, 'day'));
  }
  // Leaving after midnight also takes up the night, unless it is only a short hop
  const smallHoursEnd = midnight.hour(SMALL_HOURS_END);
  return departure.isBefore(smallHoursEnd) && arrival.isAfter(smallHoursEnd);
};

/** The cruise the night starting on a day is spent aboard, if any: the ship is the bed. */
export const cruiseOnNight = (transportations: Transportation[] = [], night: Dayjs) =>
  transportations.find((entry) => entry.type === 'cruise' && nightOnBoard(entry, night));

/** Every departure, check-in, check-out and activity of the trips, in time order. */
export const buildAgenda = (entries: TripEntries[]): AgendaEvent[] => {
  const events: (AgendaEvent | undefined)[] = [];

  for (const { trip, transportations = [], lodgings = [], activities = [] } of entries) {
    for (const transportation of transportations) {
      // A parked car or a rental is not a departure to count down to
      if (!isJourney(transportation)) continue;
      events.push(
        event(
          transportation.type === 'flight' ? 'flight' : 'transportation',
          `${transportation.id}-departure`,
          trip,
          transportation.departureTime,
          departureZone(transportation),
          { transportation }
        )
      );
    }
    for (const lodging of lodgings) {
      const timezone = stayZone(lodging);
      events.push(event('check_in', `${lodging.id}-in`, trip, lodging.startDate, timezone, { lodging }));
      events.push(event('check_out', `${lodging.id}-out`, trip, lodging.endDate, timezone, { lodging }));
    }
    for (const activity of activities) {
      events.push(event('activity', activity.id, trip, activity.startDate, stayZone(activity), { activity }));
    }
  }

  return events
    .filter((e): e is AgendaEvent => !!e)
    .sort((a, b) => a.at.valueOf() - b.at.valueOf() || a.id.localeCompare(b.id));
};

/** The first thing still to come. */
export const nextEvent = (agenda: AgendaEvent[], now: Dayjs = dayjs()) => agenda.find((e) => e.at.isAfter(now));

/** What happens on a calendar day, in time order. */
export const eventsOnDay = (agenda: AgendaEvent[], tripId: string, day: Dayjs) => {
  const key = day.format('YYYY-MM-DD');
  return agenda.filter((e) => e.trip.id === tripId && e.day === key);
};

/** The stay that covers the night starting on a day, if any. */
export const stayOnNight = (lodgings: Lodging[] = [], night: Dayjs) =>
  lodgings.find((lodging) => {
    const start = dayjs(lodging.startDate).startOf('day');
    const end = dayjs(lodging.endDate).startOf('day');
    return !night.isBefore(start) && night.isBefore(end);
  });

export type TodoItem =
  | { kind: 'passport_expired'; traveller: TravellerProfile; expiry: Dayjs }
  | { kind: 'passport_expiring'; traveller: TravellerProfile; expiry: Dayjs }
  | { kind: 'nights_without_lodging'; from: Dayjs; to: Dayjs; nights: number }
  | { kind: 'missing_confirmation'; transportation: Transportation }
  | { kind: 'no_transportation' }
  | { kind: 'list_item'; item: TripListItem; day: Dayjs; overdue: boolean };

/** When the passport a traveler would travel on runs out, if it says. */
const passportExpiry = (traveller: TravellerProfile) => {
  const passport = travelPassport(traveller.passports);
  return passport?.expiryDate ? dayjs(passport.expiryDate).endOf('day') : undefined;
};

/**
 * Things worth sorting out before a trip, worked out from what is already
 * saved: passports running out, nights with nowhere to stay, bookings
 * without a confirmation code, and to-dos that are due.
 */
export const tripTodos = (
  { trip, transportations, lodgings, listItems }: TripEntries,
  travellers: TravellerProfile[] = [],
  now: Dayjs = dayjs()
): TodoItem[] => {
  const todos: TodoItem[] = [];
  const tripEnd = dayjs(trip.endDate);

  for (const traveller of travellers) {
    const expiry = passportExpiry(traveller);
    if (!expiry) continue;
    if (expiry.isBefore(tripEnd)) {
      todos.push({ kind: 'passport_expired', traveller, expiry });
    } else if (expiry.isBefore(tripEnd.add(PASSPORT_VALIDITY_MONTHS, 'month'))) {
      todos.push({ kind: 'passport_expiring', traveller, expiry });
    }
  }

  // Only once the lodging has been loaded: an empty list and a pending one look alike
  if (lodgings) {
    const nights = tripDays(trip).slice(0, -1);
    let gap: Dayjs[] = [];
    const closeGap = () => {
      if (gap.length > 0) {
        todos.push({ kind: 'nights_without_lodging', from: gap[0], to: gap[gap.length - 1], nights: gap.length });
      }
      gap = [];
    };
    const travelling = (night: Dayjs) => (transportations || []).some((entry) => nightOnBoard(entry, night));
    for (const night of nights) {
      if (stayOnNight(lodgings, night) || travelling(night) || night.isBefore(now.startOf('day'))) {
        closeGap();
      } else {
        gap.push(night);
      }
    }
    closeGap();
  }

  if (transportations) {
    for (const transportation of transportations) {
      if (
        transportation.type === 'flight' &&
        !transportation.metadata?.reservation &&
        momentOf(transportation.departureTime, departureZone(transportation)).isAfter(now)
      ) {
        todos.push({ kind: 'missing_confirmation', transportation });
      }
    }
    if (transportations.length === 0 && dayjs(trip.startDate).isAfter(now)) {
      todos.push({ kind: 'no_transportation' });
    }
  }

  for (const { item, day, overdue } of dueTodos(listItems, now)) {
    todos.push({ kind: 'list_item', item, day, overdue });
  }

  return todos;
};
