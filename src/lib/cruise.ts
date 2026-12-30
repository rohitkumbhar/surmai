import dayjs from 'dayjs';
import { nanoid } from 'nanoid';

import { fromStored, toStored } from '@src/lib/localTime.ts';

import type { CruiseDetails, Place, PortCall, PortCallFormSchema, Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/*
  A cruise is a transportation of its own type. Its ship, cabin and ports of call are kept in its metadata, next to the
  cruise line (provider) and reservation that every transportation has there.
*/

/** The metadata of a booking holds 10,000 bytes, which this many ports leave room in. */
export const MAX_PORT_CALLS = 25;

export const isCruise = (entry?: Pick<Transportation, 'type'>) => entry?.type === 'cruise';

/** The details of a cruise; undefined for everything else. */
export const cruiseOf = (entry?: Pick<Transportation, 'type' | 'metadata'>): CruiseDetails | undefined => {
  if (!isCruise(entry)) {
    return undefined;
  }
  const { ship, cabin, portCalls } = entry?.metadata || {};
  const calls: PortCall[] = Array.isArray(portCalls) ? portCalls : [];
  return { ship, cabin, portCalls: calls.filter((call) => call?.place?.name) };
};

/** The parts of a place worth keeping. A search result also has its name in every language. */
export const placeToKeep = (place: Place | string | undefined) => {
  if (!place || typeof place === 'string') {
    return place;
  }
  const { id, name, stateName, countryName, latitude, longitude, timezone, category } = place;
  return { id, name, stateName, countryName, latitude, longitude, timezone, category };
};

/** A port of call keeps no time zone: its times are ship time, as the daily program gives them. */
const portToKeep = (place: Place): Place => {
  const { timezone: _, ...port } = placeToKeep(place) as Place;
  return port as Place;
};

/** A port in the form. The key keeps its fields together while others are added and removed. */
export const newPortCall = (call: Partial<PortCallFormSchema> = {}): PortCallFormSchema => ({
  tender: false,
  ...call,
  key: nanoid(),
});

/** The ports in the order the ship calls at them, with their times in the stored form. */
export const portCallsToSave = (calls: PortCallFormSchema[]): PortCall[] =>
  calls
    .filter((call): call is PortCallFormSchema & { place: Place } => !!call.place)
    .map((call) => ({
      place: portToKeep(call.place),
      arrival: toStored(call.arrival),
      allAboard: toStored(call.allAboard),
      tender: call.tender,
    }))
    .sort((a, b) => a.arrival.localeCompare(b.arrival));

/** Something a cruise does on a day. The times are local, as for the cruise itself. */
export type CruiseEvent =
  | { type: 'departs' | 'returns'; time: string }
  /** The ship comes into a port, or is still there from the day before */
  | { type: 'port'; call: PortCall; arrival?: string; allAboard?: string }
  /** A day without a port. Whether it is a day at sea is only known when the ports were entered. */
  | { type: 'on_board'; atSea: boolean };

/** What a cruise does on a day, in the order it happens; nothing on days before and after it. */
export const cruiseEventsOn = (
  cruise: Pick<Transportation, 'type' | 'metadata' | 'departureTime' | 'arrivalTime'>,
  day: Dayjs
): CruiseEvent[] => {
  const calls = cruiseOf(cruise)?.portCalls || [];
  const on = (time?: string) => !!time && dayjs(time).isSame(day, 'day');
  if (day.isBefore(cruise.departureTime, 'day') || day.isAfter(cruise.arrivalTime, 'day')) {
    return [];
  }

  const events: { at: string; event: CruiseEvent }[] = [];
  if (on(cruise.departureTime)) {
    events.push({ at: cruise.departureTime, event: { type: 'departs', time: cruise.departureTime } });
  }
  for (const call of calls) {
    const arrival = fromStored(call.arrival);
    const allAboard = fromStored(call.allAboard);
    if (!arrival || day.isBefore(arrival, 'day') || day.isAfter(allAboard || arrival, 'day')) {
      continue;
    }
    events.push({
      at: on(arrival) ? arrival : day.startOf('day').format('YYYY-MM-DDTHH:mm:ss'),
      event: {
        type: 'port',
        call,
        arrival: on(arrival) ? arrival : undefined,
        allAboard: on(allAboard) ? allAboard : undefined,
      },
    });
  }
  if (on(cruise.arrivalTime)) {
    events.push({ at: cruise.arrivalTime, event: { type: 'returns', time: cruise.arrivalTime } });
  }
  if (events.length === 0) {
    return [{ type: 'on_board', atSea: calls.length > 0 }];
  }
  return events.sort((a, b) => dayjs(a.at).valueOf() - dayjs(b.at).valueOf()).map(({ event }) => event);
};

/** When the first thing a cruise does on a day happens, if it has a time. */
export const cruiseTimeOn = (cruise: Transportation, day: Dayjs): string | undefined => {
  const [first] = cruiseEventsOn(cruise, day);
  if (!first || first.type === 'on_board') {
    return undefined;
  }
  return first.type === 'port' ? first.arrival : first.time;
};
