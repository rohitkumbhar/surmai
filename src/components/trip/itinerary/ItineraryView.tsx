import { Badge, Kbd, Loader, Text, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ActivityLine } from '@src/components/trip/itinerary/ActivityLine.tsx';
import {
  buildActivitiesIndex,
  buildLodgingIndex,
  buildTransportationIndex,
  itineraryDays,
} from '@src/components/trip/itinerary/helper.ts';
import classes from '@src/components/trip/itinerary/Itinerary.module.css';
import { LodgingLine } from '@src/components/trip/itinerary/LodgingLine.tsx';
import { TransportationLine } from '@src/components/trip/itinerary/TransportationLine.tsx';
import { listActivities, listLodgings, listTransportations } from '@src/lib/api';
import { monthDayFormat } from '@src/lib/dateLanguage.ts';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';
import { scrollBehavior } from '@src/lib/motion.ts';
import { singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';

import type { Activity, ItineraryLine, Lodging, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

const dayId = (day: Dayjs) => `itinerary-day-${day.format('YYYYMMDD')}`;

/**
 * The whole trip, day by day, opening at today while it is under way. The
 * day list, or J and K, jumps between days.
 */
export const ItineraryView = ({ trip, tripTravellers = [] }: { trip: Trip; tripTravellers?: TravellerProfile[] }) => {
  const tripId = trip.id;
  const { t } = useTranslation();

  const { data: activities } = useQuery<{ [key: string]: Activity[] }>({
    queryKey: ['buildActivitiesIndex', tripId],
    queryFn: async () => {
      const activitiesResult = await listActivities(tripId || '');
      return buildActivitiesIndex(activitiesResult);
    },
  });

  const { data: transportations } = useQuery<{ [key: string]: Transportation[] }>({
    queryKey: ['buildTransportationIndex', tripId],
    queryFn: async () => {
      const transportationsResult = await listTransportations(tripId || '');
      return buildTransportationIndex(transportationsResult);
    },
  });

  const { data: lodgings } = useQuery<{ [key: string]: Lodging[] }>({
    queryKey: ['buildLodgingIndex', tripId],
    queryFn: async () => {
      const lodgingsResult = await listLodgings(tripId || '');
      return buildLodgingIndex(lodgingsResult);
    },
  });

  const tripStart = dayjs(trip.startDate).startOf('day');
  const tripEnd = dayjs(trip.endDate).startOf('day');
  const today = dayjs().startOf('day');

  // Every day of the trip, and any day outside it that has something on it
  const days = useMemo(
    () => itineraryDays(trip, transportations || {}, lodgings || {}, activities || {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transportations, lodgings, activities, trip.startDate, trip.endDate]
  );

  const loaded = !!transportations && !!lodgings && !!activities;
  const todayIndex = days.findIndex(({ day }) => day.isSame(today));
  const [current, setCurrent] = useState<number | undefined>(undefined);
  const currentIndex = current ?? Math.max(todayIndex, 0);

  const goTo = (index: number, focus = true) => {
    const target = days[Math.max(0, Math.min(index, days.length - 1))];
    if (!target) return;
    setCurrent(days.indexOf(target));
    const heading = document.getElementById(dayId(target.day));
    heading?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    if (focus) heading?.focus({ preventScroll: true });
  };

  // A trip under way opens at today
  const opened = useRef(false);
  useEffect(() => {
    if (loaded && !opened.current) {
      opened.current = true;
      if (todayIndex > 0) goTo(todayIndex, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, todayIndex]);

  useShortcuts({ j: () => goTo(currentIndex + 1), k: () => goTo(currentIndex - 1) }, loaded);

  const dayNumber = (day: Dayjs) => day.diff(tripStart, 'day') + 1;
  const inTrip = (day: Dayjs) => !day.isBefore(tripStart) && !day.isAfter(tripEnd);

  return (
    <div className={classes.layout}>
      {/* Only once the days are drawn, so a jump has somewhere to land */}
      {loaded && (
        <nav className={classes.days} aria-label={t('itinerary_days', 'Days')}>
          {days.map(({ day, lines }, index) => (
            <UnstyledButton
              key={day.toISOString()}
              className={classes.dayLink}
              data-active={index === currentIndex || undefined}
              data-today={day.isSame(today) || undefined}
              aria-current={index === currentIndex ? 'true' : undefined}
              onClick={() => goTo(index)}
            >
              <span>
                <b>{day.format('ddd')}</b> {day.format(monthDayFormat())}
              </span>
              <span className={classes.dayCount}>{lines.length || ''}</span>
            </UnstyledButton>
          ))}
          {singleKeyShortcutsOn() && (
            <Text size="xs" c="dimmed" className={classes.daysHint} visibleFrom="md">
              <Kbd size="xs">J</Kbd> <Kbd size="xs">K</Kbd> {t('itinerary_days_hint', 'next and previous day')}
            </Text>
          )}
        </nav>
      )}

      <div className={classes.list}>
        {!loaded && <Loader type="dots" size="sm" />}
        {loaded &&
          days.map(({ day, lines }) => {
            const headingId = dayId(day);
            const isToday = day.isSame(today);
            return (
              <section
                key={day.toISOString()}
                aria-labelledby={headingId}
                className={classes.day}
                data-today={isToday || undefined}
                data-empty={lines.length === 0 || undefined}
              >
                <header className={classes.dayHeader}>
                  <h2 id={headingId} tabIndex={-1} className={classes.dayTitle}>
                    {day.format('dddd')}, {day.format('LL')}
                  </h2>
                  {inTrip(day) && (
                    <Text span size="xs" c="dimmed" fw={600} style={{ whiteSpace: 'nowrap' }}>
                      {t('trip_day_n', 'Day {{day}}', { day: dayNumber(day) })}
                    </Text>
                  )}
                  {isToday && (
                    <Badge size="sm" variant="light">
                      {t('today', 'Today')}
                    </Badge>
                  )}
                  {lines.length === 0 && (
                    <span className={classes.nothing}>{t('itinerary_nothing_planned', 'Nothing planned')}</span>
                  )}
                </header>
                {lines.length === 0
                  ? null
                  : lines.map((entry: ItineraryLine) => (
                      <Fragment key={entry.id}>
                        {entry.itineraryType === 'transportation' && (
                          <TransportationLine
                            transportation={entry as Transportation}
                            day={entry.day}
                            tripTravellers={tripTravellers}
                          />
                        )}
                        {entry.itineraryType === 'lodging' && (
                          <LodgingLine lodging={entry as Lodging} day={entry.day} tripTravellers={tripTravellers} />
                        )}
                        {entry.itineraryType === 'activity' && (
                          <ActivityLine activity={entry as Activity} day={entry.day} tripTravellers={tripTravellers} />
                        )}
                      </Fragment>
                    ))}
              </section>
            );
          })}
      </div>
    </div>
  );
};
