import { cruiseEventsOn, cruiseOf } from '@src/lib/cruise.ts';
import { formatTime } from '@src/lib/time.ts';

import type { CruiseEvent } from '@src/lib/cruise.ts';
import type { User } from '@src/types/auth.ts';
import type { Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

type Translate = (key: string, fallback: string, options?: Record<string, unknown>) => string;

export type CruiseRow = { type: CruiseEvent['type']; time: string; title: string; meta: string[] };

/** The rows of a cruise on a day, for the Itinerary tab and the printed itinerary alike. */
export const cruiseDayTexts = (
  t: Translate,
  cruise: Transportation,
  day: Dayjs,
  user: User | undefined
): CruiseRow[] => {
  const details = cruiseOf(cruise);
  const { provider, reservation } = cruise.metadata;
  const ship = details?.ship || provider || t('transportation_cruise', 'Cruise');
  const allDay = t('itinerary_all_day', 'All day');
  const row = (type: CruiseRow['type'], time: string, title: string, meta: (string | false | undefined)[]) => ({
    type,
    time,
    title,
    meta: meta.filter((part): part is string => !!part),
  });

  return cruiseEventsOn(cruise, day).map((event) => {
    switch (event.type) {
      case 'departs':
        return row(
          event.type,
          formatTime(event.time, user),
          t('cruise_departs_from', '{{ship}} departs from {{port}}', { ship, port: cruise.origin }),
          [
            details?.ship && provider,
            details?.cabin && `${t('cruise_cabin', 'Cabin')} ${details.cabin}`,
            reservation && `${t('transportation_confirmation_code', 'Confirmation Code')} ${reservation}`,
          ]
        );
      case 'returns':
        return row(
          event.type,
          formatTime(event.time, user),
          t('cruise_returns_to', '{{ship}} arrives in {{port}}', { ship, port: cruise.destination }),
          []
        );
      case 'port':
        return row(
          event.type,
          event.arrival ? formatTime(event.arrival, user) : allDay,
          t('cruise_in_port', 'In port: {{port}}', { port: event.call.place.name }),
          [
            event.allAboard &&
              t('cruise_all_aboard_at', 'all aboard {{time}}', { time: formatTime(event.allAboard, user) }),
            event.call.tender && t('cruise_tender_short', 'Tender'),
            ship,
          ]
        );
      case 'on_board':
        return row(
          event.type,
          allDay,
          event.atSea ? t('cruise_at_sea', 'At sea') : t('cruise_on_board', 'On board {{ship}}', { ship }),
          [event.atSea && ship]
        );
    }
  });
};
