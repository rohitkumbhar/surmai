import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

import type { Dayjs } from 'dayjs';

dayjs.extend(utc);

/*
  The one place the web app reads, writes and converts booking times.

  Surmai stores the time of a booking as the wall-clock time at the place it
  happens, encoded as if it were UTC: a flight leaving New York at 08:15 is
  stored as 08:15Z, and shown as 08:15 wherever the trip is opened. The Z is
  part of the stored form and does not mean UTC. A booking may also have the
  IANA time zone of the place; with one, the time is a real instant. Without
  one it is a floating local time. See docs/time-zones.md and its Go twin,
  backend/localtime.
*/

const STORED_FORMAT = 'YYYY-MM-DDTHH:mm:ss[Z]';
const WALL_FORMAT = 'YYYY-MM-DDTHH:mm:ss';
const DAY_MS = 24 * 60 * 60 * 1000;

/** The wall-clock part of a stored value, or of a wall-clock time without a zone. */
const wallPart = (value: string) =>
  value
    .trim()
    .replace(' ', 'T')
    .replace(/(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/, '');

/**
 * Encodes a wall-clock time picked in a form, such as a date picker's
 * "2027-04-10 08:15:00", in the stored form. The picker's fields are kept
 * as they are, whatever zone the browser is in.
 */
export const toStored = (local: string | Date | Dayjs | undefined | null): string => {
  if (!local) {
    return '';
  }
  if (typeof local === 'string') {
    // Read the fields as written rather than through the browser's clock,
    // which would move a time in the browser's own spring-forward gap.
    const wall = dayjs.utc(wallPart(local));
    return wall.isValid() ? wall.format(STORED_FORMAT) : dayjs(local).format(STORED_FORMAT);
  }
  return dayjs(local).format(STORED_FORMAT);
};

/**
 * Reads a stored value as a wall-clock time, "2027-04-10T08:15:00", for date
 * pickers and for formatting in the browser without any zone conversion.
 */
export const fromStored = (value: string | undefined | null): string | undefined => {
  if (!value) {
    return undefined;
  }
  const wall = dayjs.utc(wallPart(value));
  return wall.isValid() ? wall.format(WALL_FORMAT) : undefined;
};

/**
 * The UTC offset in milliseconds in zone at an instant, from the browser's own
 * time zone data. dayjs works it out through the browser's local clock, which
 * is an hour off inside that clock's own spring-forward gap.
 */
const offsetAt = (ms: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(ms);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return wall - Math.floor(ms / 1000) * 1000;
};

const isZone = (zone: string | undefined): zone is string => {
  if (!zone) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/**
 * Converts a stored value, or a wall-clock time read from one, to the instant
 * it is in zone. Gives undefined when the zone is unknown: the time is then
 * floating, and anything that needs an instant should leave it out rather
 * than guess.
 *
 * Daylight-saving changes are resolved as calendar apps and the backend do:
 * a time in the spring-forward gap moves forward by the length of the gap,
 * and a time in the autumn overlap is the first of the two.
 */
export const instant = (value: string | undefined | null, zone: string | undefined): Dayjs | undefined => {
  if (!value || !isZone(zone)) {
    return undefined;
  }
  const wall = dayjs.utc(wallPart(value));
  if (!wall.isValid()) {
    return undefined;
  }
  const wallMs = wall.valueOf();

  // The offsets a day either side are the offsets before and after any
  // change near this time.
  const early = wallMs - offsetAt(wallMs - DAY_MS, zone);
  const late = wallMs - offsetAt(wallMs + DAY_MS, zone);
  const fits = (ms: number) => ms + offsetAt(ms, zone) === wallMs;

  let chosen = early;
  if (fits(early) && fits(late)) {
    chosen = Math.min(early, late);
  } else if (fits(late)) {
    chosen = late;
  }
  // Otherwise it is in the gap, and the offset from before the change moves
  // it forward by the gap.
  return dayjs(chosen);
};

/**
 * Minutes between two booking times in their zones, such as a flight's
 * departure and arrival. Gives undefined when either zone is unknown.
 */
export const minutesBetween = (
  start: string | undefined | null,
  startZone: string | undefined,
  end: string | undefined | null,
  endZone: string | undefined
): number | undefined => {
  const from = instant(start, startZone);
  const to = instant(end, endZone);
  if (!from || !to) {
    return undefined;
  }
  return to.diff(from, 'minute');
};

/*
  A trip's first and last days. startDay and endDay hold them stored like
  every other date: the day at midnight, written as UTC. The legacy startDate
  and endDate, which older apps read and write, are the browser's local
  midnight and end of day as instants. The server keeps the two in step; see
  backend/tripdates.
*/

/** The stored form of the local day a date picker or a legacy date is on. */
export const toStoredDay = (date: string | Date | Dayjs | undefined | null): string | undefined => {
  if (!date) {
    return undefined;
  }
  const day = dayjs(date);
  return day.isValid() ? day.format('YYYY-MM-DD[T00:00:00Z]') : undefined;
};

/** The local midnight in this browser of a stored day, as an instant. */
export const dayStart = (storedDay: string) => dayjs(wallPart(storedDay).slice(0, 10)).startOf('day').toISOString();

/** The last moment of a stored day in this browser, as an instant. */
export const dayEnd = (storedDay: string) => dayjs(wallPart(storedDay).slice(0, 10)).endOf('day').toISOString();

/** The YYYY-MM-DD of a stored day. */
export const dayString = (storedDay: string) => wallPart(storedDay).slice(0, 10);
