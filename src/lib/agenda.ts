import dayjs from 'dayjs';

import { tripDays } from '@src/lib/tripPhase.ts';

import type { Activity, Lodging, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';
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
};

// Entries are saved as the time on the clock where they happen. When the place
// has a time zone the moment can be worked out; otherwise this browser's is used.
const instant = (localTime: string, timezone?: string) => {
  if (timezone) {
    try {
      return dayjs.tz(localTime, timezone);
    } catch {
      // An unknown zone name: fall through to the browser's own
    }
  }
  return dayjs(localTime);
};

const zoneOf = (value: unknown): string | undefined => {
  if (value && typeof value === 'object' && 'timezone' in value) {
    const timezone = (value as { timezone?: unknown }).timezone;
    return typeof timezone === 'string' && timezone !== '' ? timezone : undefined;
  }
  return undefined;
};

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
    at: instant(localTime, timezone),
    localTime,
    day: dayjs(localTime).format('YYYY-MM-DD'),
    ...entry,
  };
};

/** Every departure, check-in, check-out and activity of the trips, in time order. */
export const buildAgenda = (entries: TripEntries[]): AgendaEvent[] => {
  const events: (AgendaEvent | undefined)[] = [];

  for (const { trip, transportations = [], lodgings = [], activities = [] } of entries) {
    for (const transportation of transportations) {
      // A parked car or a rental is not a departure to count down to
      if (transportation.type === 'parking' || transportation.type === 'rental_car') continue;
      events.push(
        event(
          transportation.type === 'flight' ? 'flight' : 'transportation',
          `${transportation.id}-departure`,
          trip,
          transportation.departureTime,
          zoneOf(transportation.metadata?.origin),
          { transportation }
        )
      );
    }
    for (const lodging of lodgings) {
      const timezone = zoneOf(lodging.metadata?.place);
      events.push(event('check_in', `${lodging.id}-in`, trip, lodging.startDate, timezone, { lodging }));
      events.push(event('check_out', `${lodging.id}-out`, trip, lodging.endDate, timezone, { lodging }));
    }
    for (const activity of activities) {
      events.push(
        event('activity', activity.id, trip, activity.startDate, zoneOf(activity.metadata?.place), { activity })
      );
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
  | { kind: 'no_transportation' };

/** Many countries ask for a passport that is still valid this long after arrival. */
export const PASSPORT_VALIDITY_MONTHS = 6;

const passportExpiry = (traveller: TravellerProfile) => {
  const value = traveller.additionalFields?.find((field) => field.key === 'passport_expiry_date')?.value?.trim();
  if (!value) return undefined;
  const expiry = dayjs(value);
  return expiry.isValid() ? expiry : undefined;
};

/**
 * Things worth sorting out before a trip, worked out from what is already
 * saved: passports running out, nights with nowhere to stay, bookings
 * without a confirmation code.
 */
export const tripTodos = (
  { trip, transportations, lodgings }: TripEntries,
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
    // A night spent travelling, on a red-eye or a sleeper train, needs no bed
    const travelling = (night: Dayjs) =>
      (transportations || []).some(
        (entry) =>
          dayjs(entry.departureTime).isSame(night, 'day') && dayjs(entry.arrivalTime).isAfter(night.endOf('day'))
      );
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
        dayjs(transportation.departureTime).isAfter(now)
      ) {
        todos.push({ kind: 'missing_confirmation', transportation });
      }
    }
    if (transportations.length === 0 && dayjs(trip.startDate).isAfter(now)) {
      todos.push({ kind: 'no_transportation' });
    }
  }

  return todos;
};
