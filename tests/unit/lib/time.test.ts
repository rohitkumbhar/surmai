import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { countNights, startDateInYearFilter, travelMinutes, tripEndString, tripStartString } from '@src/lib/time';

dayjs.extend(utc);
dayjs.extend(timezone);

describe('countNights', () => {
  it('counts calendar days when check-out is later in the day than check-in', () => {
    expect(countNights('2026-11-12T11:00:00', '2026-11-14T15:00:00')).toBe(2);
  });

  it('counts an overnight stay shorter than 24 hours as one night', () => {
    expect(countNights('2026-11-15T14:00:00', '2026-11-16T10:00:00')).toBe(1);
  });

  it('counts a stay within one day as one night', () => {
    expect(countNights('2026-11-15T01:00:00', '2026-11-15T10:00:00')).toBe(1);
  });

  it('returns 0 when the end is not after the start', () => {
    expect(countNights('2026-11-15T10:00:00', '2026-11-15T10:00:00')).toBe(0);
  });
});

describe('travelMinutes', () => {
  it('takes the time zone change out of a flight between two zones', () => {
    expect(travelMinutes('2026-11-12T10:00:00', '2026-11-12T22:00:00', 'America/New_York', 'Europe/London')).toBe(420);
  });

  it('uses the local times when a timezone is missing', () => {
    expect(travelMinutes('2026-11-12T10:00:00', '2026-11-12T22:00:00', 'America/New_York')).toBe(720);
  });
});

describe('startDateInYearFilter', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // trip dates are local days written as UTC, so the year does not move with the browser
  it('starts and ends the year at midnight UTC, wherever the browser is', () => {
    vi.stubEnv('TZ', 'Asia/Dhaka');
    expect(startDateInYearFilter('startDate', '2027')).toBe(
      'startDate >= "2027-01-01 00:00:00.000Z" && startDate < "2028-01-01 00:00:00.000Z"'
    );
  });
});

describe('trip dates', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stores the picked days as midnight and the last second, written as UTC', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(tripStartString(new Date(2027, 3, 10))).toBe('2027-04-10T00:00:00Z');
    expect(tripEndString(new Date(2027, 3, 14))).toBe('2027-04-14T23:59:59Z');
    expect(tripStartString('2027-04-10')).toBe('2027-04-10T00:00:00Z');
  });
});
