import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';

import { buildAgenda, eventsOnDay, nextEvent, tripTodos } from '@src/lib/agenda';

import type { Activity, Lodging, Transportation, TravellerProfile, Trip, TripListItem } from '@src/types/trips';

dayjs.extend(utc);
dayjs.extend(timezone);

const trip = {
  id: 'trip-1',
  name: 'Tokyo',
  ownerId: 'me',
  startDate: dayjs('2027-01-11T00:00:00').toISOString(),
  endDate: dayjs('2027-01-15T23:59:59').toISOString(),
  travellers: ['p1'],
} as Trip;

const flight = (fields: Partial<Transportation> = {}) =>
  ({
    id: 'f1',
    type: 'flight',
    origin: 'JFK',
    destination: 'HND',
    departureTime: '2027-01-11T11:05:00',
    arrivalTime: '2027-01-12T14:30:00',
    metadata: { flightNumber: 'NH109' },
    ...fields,
  }) as Transportation;

const hotel = (start: string, end: string) =>
  ({ id: `h-${start}`, name: 'Gracery', startDate: `${start}T15:00:00`, endDate: `${end}T11:00:00` }) as Lodging;

const activity = (id: string, startDate: string) => ({ id, name: id, startDate }) as Activity;

describe('buildAgenda', () => {
  it('puts departures, check-ins, check-outs and activities in time order', () => {
    const agenda = buildAgenda([
      {
        trip,
        transportations: [flight()],
        lodgings: [hotel('2027-01-12', '2027-01-15')],
        activities: [activity('museum', '2027-01-13T10:00:00')],
      },
    ]);
    expect(agenda.map((e) => e.kind)).toEqual(['flight', 'check_in', 'activity', 'check_out']);
  });

  it('works out the moment from the time zone of the place when it is known', () => {
    const [event] = buildAgenda([
      { trip, transportations: [flight({ metadata: { origin: { timezone: 'America/New_York' } } })] },
    ]);
    expect(event.at.toISOString()).toBe('2027-01-11T16:05:00.000Z');
    expect(event.day).toBe('2027-01-11');
  });

  // The server keeps the zone on the booking itself, also for a place typed by hand
  it("goes by the booking's own time zone, before that of the place saved with it", () => {
    const tokyo = [
      { ...activity('lunch', '2027-01-12T12:00:00'), timezone: 'Asia/Tokyo' } as Activity,
      {
        ...activity('dinner', '2027-01-12T19:00:00'),
        timezone: 'Asia/Tokyo',
        metadata: { place: { timezone: 'UTC' } },
      } as Activity,
    ];
    const train = flight({
      id: 'train',
      type: 'train',
      departureTime: '2027-01-12T09:00:00',
      departureTimezone: 'Asia/Tokyo',
      metadata: {},
    });
    const agenda = buildAgenda([{ trip, transportations: [train], activities: tokyo }]);

    expect(agenda.map((e) => e.at.toISOString())).toEqual([
      '2027-01-12T00:00:00.000Z',
      '2027-01-12T03:00:00.000Z',
      '2027-01-12T10:00:00.000Z',
    ]);
    // 20:00 in Tokyo: everything is over, whatever this browser's clock says
    expect(nextEvent(agenda, dayjs('2027-01-12T11:00:00Z'))).toBeUndefined();
  });

  it('leaves out parking and rental cars, which are not departures', () => {
    const agenda = buildAgenda([
      { trip, transportations: [flight({ id: 'p', type: 'parking' }), flight({ id: 'r', type: 'rental_car' })] },
    ]);
    expect(agenda).toEqual([]);
  });

  it('finds the next event and the events of a day', () => {
    const agenda = buildAgenda([
      { trip, activities: [activity('a', '2027-01-13T10:00:00'), activity('b', '2027-01-14T10:00:00')] },
    ]);
    expect(nextEvent(agenda, dayjs('2027-01-13T12:00:00'))?.id).toBe('b');
    expect(eventsOnDay(agenda, 'trip-1', dayjs('2027-01-13')).map((e) => e.id)).toEqual(['a']);
  });
});

describe('tripTodos', () => {
  it('names the to-dos that are due, and leaves out the rest of the lists', () => {
    const now = dayjs('2027-01-05T20:00:00');
    const item = (name: string, fields: Partial<TripListItem>) =>
      ({ id: name, trip: trip.id, kind: 'todo', name, ...fields }) as TripListItem;
    const listItems = [
      item('later', { due: '2027-01-20 00:00:00.000Z' }),
      item('soon', { due: '2027-01-08 00:00:00.000Z' }),
      item('today', { due: '2027-01-05 00:00:00.000Z' }),
      item('overdue', { due: '2027-01-04 00:00:00.000Z' }),
      item('done', { due: '2027-01-04 00:00:00.000Z', done: true }),
      item('no day', {}),
      item('packing', { kind: 'packing' }),
    ];
    const todos = tripTodos({ trip, listItems }, [], now).flatMap((todo) => (todo.kind === 'list_item' ? [todo] : []));
    expect(todos.map(({ item: { name }, overdue }) => [name, overdue])).toEqual([
      ['overdue', true],
      ['today', false],
      ['soon', false],
    ]);
  });

  const now = dayjs('2026-12-18T12:00:00');

  it('groups the nights with nowhere to stay, counting an overnight flight as a night', () => {
    const todos = tripTodos(
      { trip, transportations: [flight()], lodgings: [hotel('2027-01-12', '2027-01-13')] },
      [],
      now
    );
    const gaps = todos.filter((todo) => todo.kind === 'nights_without_lodging');
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ nights: 2 });
    if (gaps[0].kind === 'nights_without_lodging') {
      expect(gaps[0].from.format('YYYY-MM-DD')).toBe('2027-01-13');
      expect(gaps[0].to.format('YYYY-MM-DD')).toBe('2027-01-14');
    }
  });

  it('does not count a night with a rented or parked car as a night spent travelling', () => {
    const cars = [flight({ id: 'r', type: 'rental_car' }), flight({ id: 'p', type: 'parking' })];
    for (const car of cars) {
      const todos = tripTodos({ trip, transportations: [car], lodgings: [hotel('2027-01-12', '2027-01-15')] }, [], now);
      expect(todos).toMatchObject([{ kind: 'nights_without_lodging', nights: 1 }]);
    }
  });

  it.each([
    // [what, type, departure, arrival, the nights left without lodging]
    ['a sleeper train', 'train', '2027-01-12T22:00:00', '2027-01-13T07:00:00', ['11', '13', '14']],
    ['a train over two nights', 'train', '2027-01-12T22:00:00', '2027-01-14T07:00:00', ['11', '14']],
    ['a boat arriving just after midnight', 'boat', '2027-01-12T22:00:00', '2027-01-14T01:00:00', ['11', '14']],
    ['a train leaving after midnight', 'train', '2027-01-13T00:30:00', '2027-01-13T07:00:00', ['11', '13', '14']],
    ['a short hop after midnight', 'train', '2027-01-13T00:30:00', '2027-01-13T01:30:00', ['11', '12', '13', '14']],
    ['an early train', 'train', '2027-01-13T05:30:00', '2027-01-13T09:00:00', ['11', '12', '13', '14']],
    ['a drive over several days', 'car', '2027-01-12T22:00:00', '2027-01-14T07:00:00', ['11', '13', '14']],
    ['no departure time', 'train', '', '2027-01-14T07:00:00', ['11', '12', '13', '14']],
    ['no arrival time', 'train', '2027-01-12T22:00:00', '', ['11', '12', '13', '14']],
  ])('works out the nights spent on board: %s', (_, type, departureTime, arrivalTime, expected) => {
    const journey = flight({ type, departureTime, arrivalTime });
    const nights = tripTodos({ trip, transportations: [journey], lodgings: [] }, [], now).flatMap((todo) =>
      todo.kind === 'nights_without_lodging'
        ? Array.from({ length: todo.nights }, (_night, index) => todo.from.add(index, 'day').format('DD'))
        : []
    );
    expect(nights).toEqual(expected);
  });

  it('says nothing about lodging before it has loaded', () => {
    expect(tripTodos({ trip, transportations: [flight({ metadata: { reservation: 'X' } })] }, [], now)).toEqual([]);
  });

  it('flags a flight without a confirmation code, and a trip with no travel at all', () => {
    expect(tripTodos({ trip, transportations: [flight()] }, [], now).map((todo) => todo.kind)).toEqual([
      'missing_confirmation',
    ]);
    expect(tripTodos({ trip, transportations: [] }, [], now).map((todo) => todo.kind)).toEqual(['no_transportation']);
  });

  it('flags passports that run out during the trip or within six months of it', () => {
    const traveller = (id: string, expiry: string) =>
      ({
        id,
        legalName: id,
        email: '',
        passports: [{ id: `${id}-1`, number: 'X1', expiryDate: expiry }],
      }) as TravellerProfile;
    const todos = tripTodos(
      { trip },
      [
        traveller('a', '2027-01-13'),
        traveller('b', '2027-03-01'),
        traveller('c', '2030-01-01'),
        traveller('d', 'soon'),
      ],
      now
    );
    expect(todos.map((todo) => todo.kind)).toEqual(['passport_expired', 'passport_expiring']);
  });

  it('checks the passport someone would travel on, not one they have renewed', () => {
    const renewed = {
      id: 'r',
      legalName: 'Renewed',
      email: '',
      passports: [
        { id: 'old', number: 'OLD1', expiryDate: '2026-11-01' },
        { id: 'new', number: 'NEW1', expiryDate: '2036-11-01' },
      ],
    } as TravellerProfile;
    expect(tripTodos({ trip }, [renewed], now).filter((todo) => todo.kind.startsWith('passport'))).toEqual([]);
  });
});
