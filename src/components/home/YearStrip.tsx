import { Text, Tooltip } from '@mantine/core';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/home/Home.module.css';
import { formatTripDates, tripPhase } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

const MONTHS = 12;

/** Lanes so that trips that overlap in time sit on different rows. */
const lanes = (trips: Trip[]) => {
  const ends: dayjs.Dayjs[] = [];
  return trips.map((trip) => {
    const start = dayjs(trip.startDate);
    let lane = ends.findIndex((end) => end.isBefore(start, 'day'));
    if (lane === -1) lane = ends.length;
    // A short trip's name runs past its bar, so keep the lane free for it too
    const labelDays = Math.ceil(trip.name.length * 3.2) + 4;
    const end = dayjs(trip.endDate);
    ends[lane] = end.isAfter(start.add(labelDays, 'day')) ? end : start.add(labelDays, 'day');
    return lane;
  });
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

  const shown = trips
    .filter((trip) => dayjs(trip.endDate).isAfter(start) && dayjs(trip.startDate).isBefore(end))
    .sort((a, b) => dayjs(a.startDate).valueOf() - dayjs(b.startDate).valueOf());
  const lane = lanes(shown);
  const laneCount = Math.max(...lane, 0) + 1;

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
      <div className={classes.strip} style={{ ['--lanes' as string]: laneCount }}>
        {Array.from({ length: MONTHS }, (_, index) => {
          const month = start.add(index, 'month');
          return (
            <div key={index} className={classes.month}>
              <span className={classes.monthName}>
                <span className={classes.monthLong}>{month.format('MMM')}</span>
                <span className={classes.monthShort} aria-hidden>
                  {month.format('MMM').slice(0, 1)}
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
                style={{ left: `${left}%`, width: `max(${right - left}%, 24px)`, top: `${20 + lane[index] * 28}px` }}
              >
                <span>{trip.name}</span>
              </Link>
            </Tooltip>
          );
        })}
        <span className={classes.today} style={{ left: `${offset(today)}%` }} aria-hidden />
      </div>
    </section>
  );
};
