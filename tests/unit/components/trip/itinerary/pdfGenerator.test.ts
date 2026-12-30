import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Activity, Lodging, Transportation, TravellerProfile, Trip, TripListItem } from '@src/types/trips';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';

const download = vi.fn((_fileName?: string) => undefined);
const createPdf = vi.fn((_definition: unknown) => ({ download }));

vi.mock('pdfmake/build/pdfmake', () => ({ default: { createPdf, vfs: {} } }));
vi.mock('pdfmake/build/vfs_fonts', () => ({ default: { vfs: {} } }));

// The English fallbacks, filled in as i18next would
vi.mock('i18next', () => ({
  default: {
    t: (_key: string, fallback: string, options: Record<string, unknown> = {}) =>
      fallback.replace(/{{\s*(\w+)\s*}}/g, (_match, name: string) => String(options[name] ?? '')),
    language: 'en',
  },
}));

const { downloadItinerary } = await import('@src/components/trip/itinerary/pdfGenerator.ts');

const trip = {
  id: 'trip-1',
  name: 'Paris 2026',
  description: 'A week off',
  startDate: '2026-07-04T00:00:00',
  endDate: '2026-07-07T00:00:00',
  destinations: [
    { id: 'pl-1', name: 'Paris' },
    { id: 'pl-2', name: 'Versailles' },
  ],
  participants: [{ name: 'Ada Lovelace' }, { name: 'Alan Turing' }],
} as unknown as Trip;

const flight = {
  id: 'tr-1',
  type: 'flight',
  origin: 'SFO',
  destination: 'CDG',
  departureTime: '2026-07-04T08:00:00',
  arrivalTime: '2026-07-04T12:00:00',
  metadata: { origin: { iataCode: 'SFO' }, destination: { iataCode: 'CDG' }, flightNumber: 'EA100' },
} as unknown as Transportation;

const hotel = {
  id: 'lo-1',
  type: 'hotel',
  name: 'Hotel Bristol',
  startDate: '2026-07-04T15:00:00',
  endDate: '2026-07-06T11:00:00',
} as unknown as Lodging;

const museum = {
  id: 'ac-1',
  name: 'Musee d Orsay',
  startDate: '2026-07-05T10:00:00',
  endDate: '2026-07-05T13:00:00',
} as unknown as Activity;

const travellers = [{ id: 'tp-1', legalName: 'Ada Lovelace' }] as unknown as TravellerProfile[];

const definition = (): TDocumentDefinitions => createPdf.mock.calls[0][0] as unknown as TDocumentDefinitions;
const items = () => definition().content as unknown as Record<string, unknown>[];
const fileName = () => download.mock.calls[0][0] as string;
const everything = () => JSON.stringify(items());

/** The index of the first content block mentioning `marker` anywhere inside it. */
const indexOf = (marker: string) => items().findIndex((item) => JSON.stringify(item).includes(marker));

type DayTable = {
  table: { headerRows: number; keepWithHeaderRows: number; dontBreakRows: boolean; body: unknown[][] };
};

/** Each day is a table whose header row is the day's heading. */
const days = () =>
  items()
    .filter((item) => (item.table as { headerRows?: number } | undefined)?.headerRows === 1)
    .map((item) => {
      const heading = (item as unknown as DayTable).table.body[0][0] as { columns: { text: string }[] };
      return {
        text: heading.columns[0].text,
        aside: heading.columns[1].text,
        rows: (item as unknown as DayTable).table.body.length - 1,
        pageBreak: item.pageBreak,
        block: JSON.stringify(item),
      };
    });

describe('downloadItinerary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens with the trip, its dates, destinations and travellers', () => {
    downloadItinerary(trip, [flight], [hotel], [museum], undefined, travellers);

    expect(createPdf).toHaveBeenCalledTimes(1);
    expect(items()[0]).toMatchObject({ text: 'ITINERARY' });
    expect(items()[1]).toMatchObject({ text: 'Paris 2026' });
    // Destinations and participants can be stored as objects or bare strings.
    expect(items()[2]).toMatchObject({ text: 'Jul 4, 2026 – Jul 7, 2026  ·  3 nights  ·  Paris, Versailles' });
    expect(items()[3]).toMatchObject({ text: 'Travelers: Ada Lovelace, Alan Turing' });
    expect(items()[4]).toMatchObject({ text: 'A week off' });
    expect(fileName()).toBe('Paris 2026_Itinerary.pdf');
  });

  it('prints the ports and sea days of a cruise', () => {
    const cruise = {
      ...flight,
      id: 'cruise-1',
      type: 'cruise',
      origin: 'Tampa',
      destination: 'Tampa',
      departureTime: '2026-07-04T16:00:00',
      arrivalTime: '2026-07-07T07:00:00',
      metadata: { ship: 'Aurora', portCalls: [{ place: { id: 'p1', name: 'Cozumel' }, arrival: '2026-07-06T08:00:00Z' }] },
    } as unknown as Transportation;
    downloadItinerary(trip, [cruise], [], [], undefined, travellers);

    expect(days()[1].block).toContain('At sea');
    expect(days()[2].block).toContain('In port: Cozumel');
    expect(days()[2].block).not.toContain('Tampa');
  });

  it('leaves out the destinations and travellers when the trip has neither', () => {
    downloadItinerary({ ...trip, destinations: [], participants: [] } as unknown as Trip, [], [], [], undefined);

    expect(items()[2]).toMatchObject({ text: 'Jul 4, 2026 – Jul 7, 2026  ·  3 nights' });
    expect(indexOf('Travelers')).toBe(-1);
  });

  it('lists every day of the trip, saying when nothing is planned', () => {
    downloadItinerary(trip, [flight], [hotel], [museum], undefined, travellers);

    expect(days().map((day) => day.text)).toEqual([
      'Saturday, July 4, 2026',
      'Sunday, July 5, 2026',
      'Monday, July 6, 2026',
      'Tuesday, July 7, 2026',
    ]);
    expect(days().map((day) => day.aside)).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4  ·  Nothing planned']);
    expect(days().every((day) => day.pageBreak === undefined)).toBe(true);
  });

  it('keeps a day heading with its first row, and never splits a row', () => {
    downloadItinerary(trip, [flight], [hotel], [museum], undefined, travellers);

    const table = items().find((item) => JSON.stringify(item).includes('EA100')) as unknown as DayTable;
    expect(table.table).toMatchObject({ headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true });
  });

  it('puts the events in order however they were passed in', () => {
    downloadItinerary(trip, [flight], [hotel], [museum], undefined, travellers);

    const all = everything();
    // 4 Jul 08:00 flight, 4 Jul 15:00 check-in, 5 Jul 10:00 museum.
    expect(all.indexOf('EA100')).toBeGreaterThan(-1);
    expect(all.indexOf('EA100')).toBeLessThan(all.indexOf('Check-In at Hotel Bristol'));
    expect(all.indexOf('Check-In at Hotel Bristol')).toBeLessThan(all.indexOf('Musee d Orsay'));
  });

  it('appends the notes, converted from their html', () => {
    downloadItinerary(
      { ...trip, notes: '<p>Bring an <strong>adapter</strong></p>' } as unknown as Trip,
      [],
      [],
      [],
      undefined
    );

    const notesAt = indexOf('"Notes"');
    expect(items()[notesAt]).toMatchObject({ text: 'Notes', bold: true });
    expect(JSON.stringify(items().slice(notesAt))).toContain('"bold":true');
    expect(JSON.stringify(items().slice(notesAt))).toContain('adapter');
  });

  it('has no notes section when the trip has none', () => {
    downloadItinerary(trip, [], [], [], undefined);
    expect(indexOf('"Notes"')).toBe(-1);
  });

  it('prints the lists, with what each person packs under their name', () => {
    const list = [
      { kind: 'todo', name: 'Buy insurance', due: '2026-06-20 00:00:00.000Z', done: true },
      { kind: 'packing', name: 'Adapter' },
      { kind: 'packing', name: 'T-shirts', quantity: 5, traveller: 'tp-1' },
      { kind: 'packing', name: 'Hat', traveller: 'not-shared-with-me' },
      { kind: 'idea', name: 'Tile museum' },
      { kind: 'idea', name: 'Planned already', activity: museum.id },
    ].map((item, index) => ({ id: `li-${index}`, ...item })) as unknown as TripListItem[];
    const ada = { id: 'tp-1', legalName: 'Ada Lovelace' } as unknown as TravellerProfile;
    downloadItinerary(trip, [], [], [museum], undefined, [ada], list);

    const lines = JSON.stringify(items().slice(indexOf('"To-do"')));
    expect(lines).toContain('Due Jun 20, 2026');
    const places = [
      ['Buy insurance', '"Packing"', '"Shared"', 'Adapter'],
      ['Ada Lovelace', 'T-shirts × 5', 'Another traveler', 'Hat', '"Ideas"', 'Tile museum'],
    ].map((texts) => texts.map((text) => lines.indexOf(text)));
    for (const found of places) {
      expect(Math.min(...found)).toBeGreaterThan(-1);
      expect(found).toEqual([...found].sort((a, b) => a - b));
    }
    expect(lines).not.toContain('Planned already');
  });

  it('numbers the pages and names the trip on every page after the first', () => {
    downloadItinerary(trip, [flight], [], [], undefined);

    const { header, footer, pageSize } = definition() as unknown as {
      header: (page: number) => unknown;
      footer: (page: number, pages: number) => unknown;
      pageSize: string;
    };
    expect(header(1)).toBeNull();
    expect(JSON.stringify(header(2))).toContain('Paris 2026');
    expect(JSON.stringify(footer(2, 3))).toContain('Page 2 of 3');
    expect(pageSize).toBe('A4');
  });
});

describe('how each kind of entry is laid out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows a car rental where it is picked up and where it is returned', () => {
    const rental = {
      id: 'tr-9',
      type: 'rental_car',
      origin: { name: 'CDG Terminal 2' },
      destination: 'Gare de Lyon',
      departureTime: '2026-07-04T09:00:00',
      arrivalTime: '2026-07-06T18:00:00',
      metadata: { rentalCompany: { name: 'Example Rentals' }, confirmationCode: 'RC-5' },
    } as unknown as Transportation;

    downloadItinerary(trip, [rental], [], [], undefined, travellers);

    const [pickup, between, dropOff] = days();
    expect(pickup.block).toContain('CAR RENTAL');
    expect(pickup.block).toContain('Pickup rental car from Example Rentals');
    expect(pickup.block).toContain('CDG\u00a0Terminal\u00a02');
    expect(pickup.block).toContain('RC-5');
    // only on the days it is picked up and returned
    expect(between.block).not.toContain('Example Rentals');
    expect(dropOff.block).toContain('Return rental car to Example Rentals');
    // A bare string stands in for a place that was never looked up.
    expect(dropOff.block).toContain('Gare\u00a0de\u00a0Lyon');
  });

  it('labels other journeys with their own type and their details', () => {
    const train = {
      id: 'tr-8',
      type: 'train',
      origin: 'Gare du Nord',
      destination: 'St Pancras',
      departureTime: '2026-07-05T07:10:00',
      arrivalTime: '2026-07-05T08:39:00',
      metadata: { provider: 'Eurostar', reservation: 'EU-42' },
    } as unknown as Transportation;

    downloadItinerary(trip, [train], [], [], undefined, travellers);

    const block = JSON.stringify(items()[indexOf('Eurostar')]);
    expect(block).toContain('TRAIN');
    expect(block).toContain('Gare du Nord to St Pancras');
    expect(block).toContain('Confirmation\u00a0Code\u00a0EU-42');
  });

  it('names the travellers an entry is for, and only them', () => {
    const twoTravellers = [
      { id: 'tp-1', legalName: 'Ada Lovelace' },
      { id: 'tp-2', legalName: 'Alan Turing' },
    ] as unknown as TravellerProfile[];

    downloadItinerary(
      { ...trip, participants: [] } as unknown as Trip,
      [{ ...flight, travellers: ['tp-2'] } as unknown as Transportation],
      [],
      [],
      undefined,
      twoTravellers
    );

    const block = JSON.stringify(items()[indexOf('EA100')]);
    expect(block).toContain('Alan Turing');
    expect(block).not.toContain('Ada Lovelace');
  });

  it('says "All day" between the first and the last day of a journey', () => {
    const train = {
      id: 'tr-9',
      type: 'train',
      origin: 'Seattle',
      destination: 'Chicago',
      departureTime: '2026-07-04T16:55:00',
      arrivalTime: '2026-07-06T08:33:00',
    } as unknown as Transportation;

    downloadItinerary(trip, [train], [], [], undefined, travellers);

    const [first, between, last] = days().map(({ block }) => block);
    expect(first).not.toContain('All day');
    expect(between).toContain('All day');
    expect(last).not.toContain('All day');
  });

  it('says which night of a stay it is on the nights in between', () => {
    downloadItinerary(trip, [], [hotel], [], undefined, travellers);

    const [checkIn, night, checkOut] = days();
    expect(checkIn.block).toContain('Check-In at Hotel Bristol');
    expect(night.block).toContain('Stay at Hotel Bristol');
    expect(night.block).toContain('Night\u00a02\u00a0of\u00a02');
    expect(checkOut.block).toContain('Check-Out from Hotel Bristol');
  });
});

describe('which day each entry falls on', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const daysWith = (marker: string) =>
    days()
      .filter((day) => day.block.includes(marker))
      .map((day) => day.text);

  it('repeats a stay on every day it covers, including the days in between', () => {
    downloadItinerary(trip, [], [hotel], [], undefined, travellers);

    // Check-in on the 4th, a night on the 5th with neither end on that day,
    // and check-out on the 6th.
    expect(daysWith('Hotel Bristol')).toEqual([
      'Saturday, July 4, 2026',
      'Sunday, July 5, 2026',
      'Monday, July 6, 2026',
    ]);
  });

  it('shows an activity only on the day it starts', () => {
    downloadItinerary(trip, [], [], [museum], undefined, travellers);

    expect(daysWith('Musee d Orsay')).toEqual(['Sunday, July 5, 2026']);
  });

  it('shows an overnight journey on both the day it leaves and the day it lands', () => {
    const overnight = {
      ...flight,
      departureTime: '2026-07-05T22:00:00',
      arrivalTime: '2026-07-06T07:00:00',
    } as unknown as Transportation;

    downloadItinerary(trip, [overnight], [], [], undefined, travellers);

    expect(daysWith('EA100')).toEqual(['Sunday, July 5, 2026', 'Monday, July 6, 2026']);
  });

  it('still lists the days of a trip with nothing planned', () => {
    downloadItinerary(trip, [], [], [], undefined);

    expect(items()[0]).toMatchObject({ text: 'ITINERARY' });
    expect(days().map((day) => day.aside)).toEqual([
      'Day 1  ·  Nothing planned',
      'Day 2  ·  Nothing planned',
      'Day 3  ·  Nothing planned',
      'Day 4  ·  Nothing planned',
    ]);
    expect(download).toHaveBeenCalledTimes(1);
  });
});
