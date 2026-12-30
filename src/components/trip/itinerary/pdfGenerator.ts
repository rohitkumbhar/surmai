import dayjs from 'dayjs';
import i18n from 'i18next';
import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';

import { whereToFind } from '@src/components/places/placeAddress.ts';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { cruiseDayTexts } from '@src/components/trip/itinerary/cruiseDayTexts.ts';
import {
  buildActivitiesIndex,
  buildLodgingIndex,
  buildTransportationIndex,
  itineraryDays,
} from '@src/components/trip/itinerary/helper.ts';
import { isCruise } from '@src/lib/cruise.ts';
import { dayString } from '@src/lib/localTime.ts';
import { countNights, formatTime } from '@src/lib/time.ts';
import { formatTripDates, tripDays } from '@src/lib/tripPhase.ts';

import type { ItineraryDay } from '@src/components/trip/itinerary/helper.ts';
import type { User } from '@src/types/auth.ts';
import type {
  Activity,
  ItineraryLine,
  Lodging,
  Transportation,
  TravellerProfile,
  Trip,
  TripListItem,
} from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';
import type { Column, Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';

// @ts-expect-error pdfmake fonts
pdfMake.vfs = pdfFonts.pdfMake ? pdfFonts.pdfMake.vfs : (pdfFonts as any).vfs;

/*
 * The printed itinerary is the Itinerary tab on paper: a heading for each day
 * and a row for each thing on it, with its time, what kind of thing it is and
 * its details. It is black on white with hairlines, so it prints well in
 * greyscale; colour is kept to the small type labels.
 */
const INK = '#1f2328';
export const MUTED = '#5b6372';
export const RULE = '#d0d5dc';
const LINK = '#1c4f8a';

// The same tones as the Itinerary tab, dark enough for paper
const TONES = {
  transportation: '#2b4c7e',
  lodging: '#862e9c',
  activity: '#087f5b',
};

// US readers print on Letter, everyone else on A4
const isLetter = () => i18n.language === 'en-US';
const MARGIN_X = 44;
const contentWidth = () => (isLetter() ? 612 : 595.28) - 2 * MARGIN_X;

type Row = {
  time?: string;
  type: string;
  tone: string;
  title: string;
  meta: Array<string | undefined | false>;
  travellers?: string;
  notes?: string;
};

const t = (key: string, fallback: string, options?: Record<string, unknown>) =>
  i18n.t(key, fallback, options || {}) as string;

const getName = (obj: unknown): string => {
  if (!obj) return '';
  if (typeof obj === 'string') return obj.trim();
  if (typeof obj === 'object' && 'name' in obj && obj.name) return String(obj.name);
  return String(obj);
};

const travellerNames = (ids: string[] | undefined, tripTravellers: TravellerProfile[]) =>
  ids?.length
    ? tripTravellers
        .filter((traveller) => ids.includes(traveller.id))
        .map((traveller) => traveller.legalName)
        .join(', ')
    : '';

const cost = (value?: { value?: number; currency?: string }) =>
  value?.value ? `${t('cost', 'Cost')} ${formatCost(value)}` : '';

const sameDay = (date: string | undefined, day: Dayjs) => !!date && dayjs(date).startOf('day').isSame(day, 'day');

/** The rows one entry makes on a day, worded as on the Itinerary tab. */
const rowsFor = (
  line: ItineraryLine,
  day: Dayjs,
  user: User | undefined,
  tripTravellers: TravellerProfile[]
): Row[] => {
  if (line.itineraryType === 'transportation') {
    const transportation = line as Transportation;
    const metadata = transportation.metadata || {};
    const leaves = sameDay(transportation.departureTime, day);
    const arrives = sameDay(transportation.arrivalTime, day);
    const travellers = travellerNames(transportation.travellers, tripTravellers);

    if (isCruise(transportation)) {
      return cruiseDayTexts(t, transportation, day, user).map((row) => {
        const departs = row.type === 'departs';
        return {
          time: row.time,
          type: t('transportation_cruise', 'Cruise'),
          tone: TONES.transportation,
          title: row.title,
          meta: [...row.meta, departs && cost(transportation.cost)],
          travellers: departs ? travellers : undefined,
          notes: departs ? metadata.notes : undefined,
        };
      });
    }

    if (transportation.type === 'rental_car') {
      const company = getName(metadata.rentalCompany) || t('unknown', 'Unknown');
      const type = t('transportation_rental_car', 'Car Rental');
      const tone = TONES.transportation;
      const rows: Row[] = [];
      if (leaves) {
        rows.push({
          time: formatTime(transportation.departureTime, user),
          type,
          tone,
          title: t('pickup_rental_car', 'Pickup rental car from {{ origin }}', { origin: company }),
          meta: [getName(transportation.origin), metadata.confirmationCode, cost(transportation.cost)],
          travellers,
          notes: metadata.notes,
        });
      }
      if (arrives) {
        rows.push({
          time: formatTime(transportation.arrivalTime, user),
          type,
          tone,
          title: t('return_rental_car', 'Return rental car to {{ destination }}', { destination: company }),
          meta: [getName(transportation.destination)],
          travellers,
        });
      }
      return rows;
    }

    return [
      {
        time: leaves
          ? formatTime(transportation.departureTime, user)
          : arrives
            ? formatTime(transportation.arrivalTime, user)
            : t('itinerary_all_day', 'All day'),
        type: t(`transportation_${transportation.type}`, transportation.type),
        tone: TONES.transportation,
        title: t('transportation_from_to', '{{ origin }} to {{ destination }}', {
          origin: getName(transportation.origin),
          destination: getName(transportation.destination),
        }),
        meta: [
          leaves && arrives
            ? t('itinerary_arrives', 'arrives {{time}}', { time: formatTime(transportation.arrivalTime, user) })
            : leaves
              ? t('itinerary_arrives', 'arrives {{time}}', {
                  time:
                    dayjs(transportation.arrivalTime).format('ddd ll') +
                    ' ' +
                    formatTime(transportation.arrivalTime, user),
                })
              : '',
          leaves ? getName(metadata.provider) : '',
          metadata.flightNumber,
          metadata.reservation &&
            `${t('transportation_confirmation_code', 'Confirmation Code')} ${metadata.reservation}`,
          metadata.seats && `${t('seats', 'Seats')} ${metadata.seats}`,
          leaves ? metadata.originAddress : '',
          arrives ? metadata.destinationAddress : '',
          leaves ? cost(transportation.cost) : '',
        ],
        travellers,
        notes: leaves ? metadata.notes : undefined,
      },
    ];
  }

  if (line.itineraryType === 'lodging') {
    const lodging = line as Lodging;
    const checkIn = sameDay(lodging.startDate, day);
    const checkOut = !checkIn && sameDay(lodging.endDate, day);
    const night = day.startOf('day').diff(dayjs(lodging.startDate).startOf('day'), 'day') + 1;
    const nights = countNights(lodging.startDate, lodging.endDate);
    return [
      {
        time: checkIn
          ? formatTime(lodging.startDate, user)
          : checkOut
            ? formatTime(lodging.endDate, user)
            : t('itinerary_night', 'Night'),
        type: t(`lodging_${lodging.type}`, t('expense_category_lodging', 'Lodging')),
        tone: TONES.lodging,
        title: checkIn
          ? t('check_in_at', 'Check-In at {{ name }}', { name: lodging.name?.trim() })
          : checkOut
            ? t('check_out_from', 'Check-Out from {{name }}', { name: lodging.name?.trim() })
            : t('stay_at', 'Stay at {{ name }}', { name: lodging.name?.trim() }),
        meta: [
          whereToFind(lodging).label,
          checkIn && nights > 0 ? t('trip_nights', '{{count}} nights', { count: nights }) : '',
          !checkIn && !checkOut && nights > 0
            ? t('itinerary_night_of', 'Night {{night}} of {{nights}}', { night, nights })
            : '',
          checkIn && lodging.confirmationCode
            ? `${t('lodging_confirmation_code', 'Confirmation Code')} ${lodging.confirmationCode}`
            : '',
          checkIn ? cost(lodging.cost) : '',
        ],
        travellers: checkIn ? travellerNames(lodging.travellers, tripTravellers) : undefined,
        notes: checkIn ? lodging.metadata?.notes : undefined,
      },
    ];
  }

  const activity = line as Activity;
  const startsToday = sameDay(activity.startDate, day);
  const endsToday = sameDay(activity.endDate, day);
  return [
    {
      time: startsToday ? formatTime(activity.startDate, user) : undefined,
      type: t('activity_label', 'Activity'),
      tone: TONES.activity,
      title: activity.name,
      meta: [
        activity.metadata?.isDraft ? t('activity_draft', 'Draft') : '',
        whereToFind(activity).label,
        endsToday && activity.endDate
          ? t('itinerary_until', 'until {{time}}', { time: formatTime(activity.endDate, user) })
          : '',
        startsToday && activity.confirmationCode
          ? `${t('transportation_confirmation_code', 'Confirmation Code')} ${activity.confirmationCode}`
          : '',
        startsToday ? cost(activity.cost) : '',
      ],
      travellers: startsToday ? travellerNames(activity.travellers, tripTravellers) : undefined,
      notes: startsToday ? [activity.description, activity.metadata?.notes].filter(Boolean).join('\n') : undefined,
    },
  ];
};

// A short detail such as "Cost $410.56" stays on one line; an address may wrap
const keepTogether = (part: string | undefined | false) =>
  part && part.length <= 32 ? part.replace(/ /g, '\u00a0') : part || '';

const rowCells = (row: Row): TableCell[] => [
  // A time stays on one line; "Toute la journée" may take two
  { text: row.time || '', bold: true, color: INK, fontSize: 9.5, noWrap: /\d/.test(row.time || '') },
  {
    text: row.type.toUpperCase(),
    color: row.tone,
    fontSize: 7,
    bold: true,
    characterSpacing: 0.4,
    margin: [0, 1.5, 0, 0],
  },
  {
    stack: [
      { text: row.title, bold: true, color: INK, fontSize: 10 },
      ...(row.meta.filter(Boolean).length
        ? [
            {
              text: row.meta.filter(Boolean).map(keepTogether).join('  ·  '),
              color: MUTED,
              fontSize: 8.5,
              margin: [0, 1, 0, 0],
            },
          ]
        : []),
      ...(row.travellers ? [{ text: row.travellers, color: MUTED, fontSize: 8.5, margin: [0, 1, 0, 0] }] : []),
      ...(row.notes ? [{ text: row.notes, color: INK, fontSize: 8.5, italics: true, margin: [0, 2, 0, 0] }] : []),
    ] as Content[],
  },
];

/** One day: its heading, kept with its first row, then a row for each thing on it. */
const dayTable = (
  trip: Trip,
  { day, lines }: ItineraryDay,
  user: User | undefined,
  tripTravellers: TravellerProfile[]
) => {
  const tripStart = dayjs(trip.startDate).startOf('day');
  const tripEnd = dayjs(trip.endDate).startOf('day');
  const inTrip = !day.isBefore(tripStart) && !day.isAfter(tripEnd);
  const rows = lines.flatMap((line) => rowsFor(line, day, user, tripTravellers));
  const aside = [
    inTrip ? t('trip_day_n', 'Day {{day}}', { day: day.diff(tripStart, 'day') + 1 }) : '',
    rows.length === 0 ? t('itinerary_nothing_planned', 'Nothing planned') : '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  const heading: TableCell[] = [
    {
      colSpan: 3,
      columns: [
        { text: day.format('dddd, LL'), bold: true, fontSize: 11.5, color: INK, width: '*' },
        { text: aside, fontSize: 8.5, color: MUTED, alignment: 'right', width: 'auto', margin: [0, 2, 0, 0] },
      ],
    },
    {},
    {},
  ];

  return {
    table: {
      widths: [50, 64, '*'],
      headerRows: 1,
      keepWithHeaderRows: rows.length ? 1 : 0,
      dontBreakRows: true,
      body: [heading, ...rows.map(rowCells)],
    },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
        i === 1 ? 0.8 : i === 0 || i === node.table.body.length ? 0 : 0.4,
      hLineColor: (i: number) => (i === 1 ? INK : RULE),
      vLineWidth: () => 0,
      paddingLeft: (i: number) => (i === 0 ? 0 : 6),
      paddingRight: (i: number, node: { table: { widths?: unknown[] } }) =>
        i === (node.table.widths?.length || 1) - 1 ? 0 : 6,
      paddingTop: (i: number) => (i === 0 ? 0 : 5),
      paddingBottom: (i: number) => (i === 0 ? 3 : 5),
    },
    margin: [0, 16, 0, 0],
  } as Content;
};

export const tripHeader = (trip: Trip, kind: string, tripTravellers: TravellerProfile[]): Content[] => {
  const nights = Math.max(tripDays(trip).length - 1, 0);
  const travellers =
    trip.participants?.map((participant) => getName(participant)).filter(Boolean) ||
    tripTravellers.map((traveller) => traveller.legalName);
  return [
    { text: kind.toUpperCase(), fontSize: 7.5, bold: true, color: MUTED, characterSpacing: 1 },
    { text: trip.name, fontSize: 20, bold: true, color: INK, margin: [0, 2, 0, 4] },
    {
      text: [
        formatTripDates(trip),
        nights > 0 ? t('trip_nights', '{{count}} nights', { count: nights }) : '',
        (trip.destinations || []).map((destination) => getName(destination)).join(', '),
      ]
        .filter(Boolean)
        .join('  ·  '),
      fontSize: 9.5,
      color: INK,
    },
    ...(travellers.length
      ? [{ text: `${t('trip_travellers', 'Travelers')}: ${travellers.join(', ')}`, fontSize: 9.5, color: MUTED }]
      : []),
    ...(trip.description ? [{ text: trip.description, fontSize: 9.5, color: MUTED, margin: [0, 6, 0, 0] }] : []),
    {
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth(), y2: 0, lineWidth: 0.4, lineColor: RULE }],
      margin: [0, 10, 0, 0],
    },
  ] as Content[];
};

const htmlToPdfMake = (html: string): Content[] => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const parseNodes = (nodes: NodeList): Content[] => {
    const content: Content[] = [];

    nodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent?.trim()) {
          content.push({ text: node.textContent });
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as HTMLElement;
        const nodeName = element.nodeName.toLowerCase();

        switch (nodeName) {
          case 'p':
            content.push({ text: parseNodes(element.childNodes), margin: [0, 3, 0, 3] });
            break;
          case 'b':
          case 'strong':
            content.push({ text: parseNodes(element.childNodes), bold: true });
            break;
          case 'i':
          case 'em':
            content.push({ text: parseNodes(element.childNodes), italics: true });
            break;
          case 'u':
            content.push({ text: parseNodes(element.childNodes), decoration: 'underline' });
            break;
          case 'a':
            content.push({
              text: parseNodes(element.childNodes),
              link: element.getAttribute('href') || '',
              color: LINK,
              decoration: 'underline',
            });
            break;
          case 'h1':
            content.push({
              text: parseNodes(element.childNodes),
              fontSize: 14,
              bold: true,
              color: INK,
              margin: [0, 10, 0, 4],
            });
            break;
          case 'h2':
            content.push({
              text: parseNodes(element.childNodes),
              fontSize: 12.5,
              bold: true,
              color: INK,
              margin: [0, 8, 0, 3],
            });
            break;
          case 'h3':
            content.push({
              text: parseNodes(element.childNodes),
              fontSize: 11.5,
              bold: true,
              color: INK,
              margin: [0, 6, 0, 2],
            });
            break;
          case 'h4':
            content.push({
              text: parseNodes(element.childNodes),
              fontSize: 10.5,
              bold: true,
              color: INK,
              margin: [0, 4, 0, 2],
            });
            break;
          case 'ul':
            content.push({ ul: parseNodes(element.childNodes).filter((c) => (c as any).text || (c as any).stack) });
            break;
          case 'ol':
            content.push({ ol: parseNodes(element.childNodes).filter((c) => (c as any).text || (c as any).stack) });
            break;
          case 'li':
            content.push({ stack: parseNodes(element.childNodes) });
            break;
          case 'img':
            if (element.getAttribute('src')) {
              content.push({
                image: element.getAttribute('src') as string,
                width: 400,
                margin: [0, 5, 0, 5],
              });
            }
            break;
          case 'table':
            {
              const rows: any[][] = [];
              element.querySelectorAll('tr').forEach((tr) => {
                const row: any[] = [];
                tr.querySelectorAll('td, th').forEach((cell) => {
                  row.push({
                    stack: parseNodes(cell.childNodes),
                    bold: cell.nodeName.toLowerCase() === 'th',
                    fillColor: cell.nodeName.toLowerCase() === 'th' ? '#f1f3f5' : undefined,
                  });
                });
                if (row.length > 0) {
                  rows.push(row);
                }
              });
              if (rows.length > 0) {
                content.push({
                  table: {
                    body: rows,
                  },
                  layout: {
                    hLineWidth: () => 0.5,
                    vLineWidth: () => 0.5,
                    hLineColor: () => RULE,
                    vLineColor: () => RULE,
                  },
                  margin: [0, 5, 0, 5],
                });
              }
            }
            break;
          case 'br':
            content.push({ text: '\n' });
            break;
          default:
            content.push(...parseNodes(element.childNodes));
        }
      }
    });

    return content;
  };

  return parseNodes(doc.body.childNodes);
};

const document = (trip: Trip, kind: string, content: Content[]): TDocumentDefinitions => ({
  info: { title: `${trip.name} · ${kind}`, subject: kind, creator: 'Surmai' },
  pageSize: isLetter() ? 'LETTER' : 'A4',
  pageMargins: [MARGIN_X, 46, MARGIN_X, 48],
  header: (currentPage: number) =>
    currentPage === 1
      ? null
      : {
          columns: [
            { text: trip.name, bold: true },
            { text: kind, alignment: 'right' },
          ],
          fontSize: 8,
          color: MUTED,
          margin: [MARGIN_X, 22, MARGIN_X, 0],
        },
  footer: (currentPage: number, pageCount: number) => ({
    columns: [
      { text: formatTripDates(trip) },
      {
        text: t('page_of', 'Page {{page}} of {{pages}}', { page: currentPage, pages: pageCount }),
        alignment: 'right',
      },
    ],
    fontSize: 8,
    color: MUTED,
    margin: [MARGIN_X, 18, MARGIN_X, 0],
  }),
  content,
  defaultStyle: { color: INK, fontSize: 9.5, lineHeight: 1.2 },
});

export const sectionHeading = (title: string): Content[] => [
  { text: title, fontSize: 11.5, bold: true, color: INK, margin: [0, 18, 0, 4] },
  {
    canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth(), y2: 0, lineWidth: 0.8, lineColor: INK }],
    margin: [0, 0, 0, 6],
  },
];

const notes = (trip: Trip): Content[] =>
  trip.notes ? [...sectionHeading(t('trip_notes', 'Notes')), ...htmlToPdfMake(trip.notes)] : [];

/** A box to tick with a pen, or one that is ticked already. The printed font has no such characters. */
const tickBox = (done: boolean): Column => ({
  canvas: [
    { type: 'rect', x: 0, y: 0, w: 8, h: 8, r: 1, lineWidth: 0.7, lineColor: done ? MUTED : INK },
    ...(done
      ? [
          {
            type: 'polyline' as const,
            points: [
              { x: 1.8, y: 4.2 },
              { x: 3.4, y: 6 },
              { x: 6.4, y: 2.2 },
            ],
            lineWidth: 0.9,
            lineColor: MUTED,
          },
        ]
      : []),
  ],
  width: 14,
  margin: [0, 1.5, 0, 0],
});

const listLine = (item: TripListItem, detail: string): Content => ({
  columns: [
    ...(item.kind === 'idea' ? [] : [tickBox(!!item.done)]),
    {
      width: '*',
      text: [
        { text: item.quantity ? `${item.name} × ${item.quantity}` : item.name, color: item.done ? MUTED : INK },
        ...(detail ? [{ text: `  ${detail}`, color: MUTED, fontSize: 8.5 }] : []),
      ],
    },
  ],
  margin: [0, 2, 0, 2],
  unbreakable: true,
});

/** The to-dos, what each person packs and the ideas that are not planned, to take along on paper. */
const lists = (items: TripListItem[], activities: Activity[], tripTravellers: TravellerProfile[]): Content[] => {
  const nameOf = (id: string | undefined) =>
    id
      ? tripTravellers.find((traveller) => traveller.id === id)?.legalName ||
        t('list_other_traveller', 'Another traveler')
      : '';
  const todos = items.filter((item) => item.kind === 'todo');
  const packing = items.filter((item) => item.kind === 'packing');
  const ideas = items.filter(
    (item) => item.kind === 'idea' && !activities.some((activity) => activity.id === item.activity)
  );

  const people = [...new Set(packing.map((item) => nameOf(item.traveller)))].sort((a, b) => a.localeCompare(b));
  return [
    ...(todos.length ? sectionHeading(t('list_todo', 'To-do')) : []),
    ...todos.map((item) => {
      const due = item.due ? t('list_due_on', 'Due {{date}}', { date: dayjs(dayString(item.due)).format('ll') }) : '';
      return listLine(item, [nameOf(item.traveller), due, item.notes].filter(Boolean).join('  ·  '));
    }),
    ...(packing.length ? sectionHeading(t('list_packing', 'Packing')) : []),
    ...people.flatMap((person) => [
      ...(people.length > 1 || person
        ? [{ text: person || t('list_shared', 'Shared'), bold: true, color: INK, margin: [0, 5, 0, 1] } as Content]
        : []),
      ...packing.filter((item) => nameOf(item.traveller) === person).map((item) => listLine(item, '')),
    ]),
    ...(ideas.length ? sectionHeading(t('list_ideas', 'Ideas')) : []),
    ...ideas.map((item) => listLine(item, [item.notes, item.link].filter(Boolean).join('  ·  '))),
  ];
};

/** Downloads a document about the trip that looks like the itinerary. */
export const downloadDocument = (trip: Trip, kind: string, content: Content[]) =>
  pdfMake.createPdf(document(trip, kind, content)).download(`${trip.name}_${kind.replace(/ /g, '_')}.pdf`);

const daysOf = (trip: Trip, transportations: Transportation[], lodgings: Lodging[], activities: Activity[]) =>
  itineraryDays(
    trip,
    buildTransportationIndex(transportations),
    buildLodgingIndex(lodgings),
    buildActivitiesIndex(activities)
  );

/** Every day of the trip on as few pages as it takes, the lists and notes at the end. */
export const downloadItinerary = (
  trip: Trip,
  transportations: Transportation[],
  lodgings: Lodging[],
  activities: Activity[],
  user: User | undefined,
  tripTravellers: TravellerProfile[] = [],
  listItems: TripListItem[] = []
) => {
  dayjs.locale(i18n.language);
  const kind = t('itinerary', 'Itinerary');
  const content: Content[] = [
    ...tripHeader(trip, kind, tripTravellers),
    ...daysOf(trip, transportations, lodgings, activities).map((day) => dayTable(trip, day, user, tripTravellers)),
    ...lists(listItems, activities, tripTravellers),
    ...notes(trip),
  ];

  downloadDocument(trip, kind, content);
};
