import { rem, Text, Tooltip } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/home/Home.module.css';
import { placeOnStrip } from '@src/components/home/yearStripLayout.ts';
import { formatTripDates, tripPhase } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

const MONTHS = 12;

// A bar's padding and border either side of its name, and the space kept between names, at the standard text size
const BAR_PADDING = 14;
const NAME_GAP = 8;

let canvas: HTMLCanvasElement | undefined;

/** How much larger text is drawn than at the standard size: 1.125 on a phone, more if the reader chose so. */
const textScale = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

/** How wide a trip's name is in the bar's font, measured rather than guessed. */
const nameWidth = (name: string, font: string) => {
  canvas = canvas || document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return name.length * 7;
  context.font = font;
  return context.measureText(name).width;
};

/**
 * The next twelve months at a glance: every trip as a bar on its dates, today
 * marked, and how many weekends have no trip yet.
 */
export const YearStrip = ({ trips }: { trips: Trip[] }) => {
  const { t } = useTranslation();
  const today = dayjs().startOf('day');
  const start = today.startOf('month');
  const end = start.add(MONTHS, 'month');
  const span = end.diff(start, 'day');
  const offset = (value: dayjs.Dayjs) => (Math.min(Math.max(value.diff(start, 'day'), 0), span) / span) * 100;

  const { ref: stripRef, width: stripWidth } = useElementSize();

  const shown = trips
    .filter((trip) => dayjs(trip.endDate).isAfter(start) && dayjs(trip.startDate).isBefore(end))
    .sort((a, b) => dayjs(a.startDate).valueOf() - dayjs(b.startDate).valueOf());
  // The days a name covers depend on how wide the strip is: three times as
  // many on a phone as on a desktop
  const pxPerDay = (stripWidth || 900) / span;
  const scale = textScale();
  const font = `650 ${11 * scale}px ${getComputedStyle(document.body).fontFamily}`;
  const day = (value: dayjs.Dayjs) => Math.min(Math.max(value.diff(start, 'day'), 0), span);
  const placement = placeOnStrip(
    shown.map((trip) => ({
      start: day(dayjs(trip.startDate).startOf('day')),
      end: day(dayjs(trip.endDate).startOf('day').add(1, 'day')),
      labelDays: (nameWidth(trip.name, font) + BAR_PADDING * scale) / pxPerDay,
    })),
    span,
    (NAME_GAP * scale) / pxPerDay
  );
  const laneCount = Math.max(...placement.map((place) => place.lane), 0) + 1;

  // Weekends from today to the end of the window that no trip touches
  let weekends = 0;
  let free = 0;
  for (let saturday = today.day(6); saturday.isBefore(end); saturday = saturday.add(7, 'day')) {
    weekends++;
    const sunday = saturday.add(1, 'day');
    const busy = trips.some(
      (trip) =>
        !dayjs(trip.startDate).startOf('day').isAfter(sunday) && !dayjs(trip.endDate).startOf('day').isBefore(saturday)
    );
    if (!busy) free++;
  }

  return (
    <section className={classes.panel} aria-labelledby="year-strip-title">
      <header className={classes.panelHead}>
        <h2 id="year-strip-title" className={classes.panelTitle}>
          {t('year_strip_title', 'Next 12 months')}
        </h2>
        <Text size="xs" c="dimmed" className="surmai-numbers">
          {t('year_strip_free_weekends', '{{free}} of {{weekends}} weekends without a trip', { free, weekends })}
        </Text>
      </header>
      <div ref={stripRef} className={classes.strip} style={{ ['--lanes' as string]: laneCount }}>
        {Array.from({ length: MONTHS }, (_, index) => {
          const month = start.add(index, 'month');
          return (
            <div key={index} className={classes.month}>
              <span className={classes.monthName}>
                <span className={classes.monthLong}>{month.format('MMM')}</span>
                <span className={classes.monthShort} aria-hidden>
                  {/* In Japanese a month's name is its number */}
                  {month.format('MMM').match(/^(\d+|.)/)?.[0]}
                </span>
                {month.month() === 0 && <span className={classes.monthYear}> {month.format('YYYY')}</span>}
              </span>
            </div>
          );
        })}
        {shown.map((trip, index) => {
          const left = offset(dayjs(trip.startDate).startOf('day'));
          const right = offset(dayjs(trip.endDate).startOf('day').add(1, 'day'));
          const phase = tripPhase(trip).phase;
          return (
            <Tooltip key={trip.id} label={`${trip.name} · ${formatTripDates(trip)}`}>
              <Link
                to={`/trips/${trip.id}`}
                className={classes.bar}
                data-phase={phase}
                aria-label={`${trip.name}, ${formatTripDates(trip)}`}
                style={{
                  // a short bar is 24px wide, and stays on the strip at its far end
                  left: `min(${left}%, calc(100% - ${rem(24)}))`,
                  width: `max(${right - left}%, ${rem(24)})`,
                  top: rem(20 + placement[index].lane * 28),
                }}
              >
                <span
                  style={
                    placement[index].labelShift > 0
                      ? { marginInlineStart: `${-placement[index].labelShift * pxPerDay}px` }
                      : undefined
                  }
                >
                  {trip.name}
                </span>
              </Link>
            </Tooltip>
          );
        })}
        <span className={classes.today} style={{ left: `${offset(today)}%` }} aria-hidden />
      </div>
    </section>
  );
};
