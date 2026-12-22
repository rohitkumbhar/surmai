import { Badge, Loader, Text } from '@mantine/core';
import { IconAlertTriangle, IconBed, IconCircleCheck, IconPlane, IconTicket } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/home/Home.module.css';
import { tripTodos } from '@src/lib/agenda.ts';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { tripSwatch } from '@src/lib/tripCover.ts';
import { formatTripDates, tripPhase } from '@src/lib/tripPhase.ts';

import type { TripEntries } from '@src/lib/agenda.ts';
import type { Trip } from '@src/types/trips.ts';
import type { CSSProperties, ReactNode } from 'react';

/** Where there is no room for a range on one line, it breaks between the dates. */
const breakBetweenDates = (range: string) => range.replaceAll(' ', '\u00a0').replace('–\u00a0', '– ');

/**
 * Trips as rows: name and places, dates, where each stands, what is booked or
 * still missing, and whether it is on this device.
 */
export const TripsTable = ({
  id,
  title,
  description,
  trips,
  pending,
  emptyText,
  entries = [],
  savedTripIds,
  action,
}: {
  id: string;
  title: string;
  description?: string;
  trips: Trip[];
  pending?: boolean;
  emptyText: ReactNode;
  entries?: TripEntries[];
  savedTripIds?: Set<string>;
  action?: ReactNode;
}) => {
  const { t } = useTranslation();
  const phaseLabel = useTripPhaseLabel();
  // A column no trip has anything for is left out rather than kept blank
  const showBooked = trips.some((trip) => entries.some((entry) => entry.trip.id === trip.id));
  const showSaved = trips.some((trip) => savedTripIds?.has(trip.id));
  const columns = 2 + Number(showBooked) + Number(showSaved);

  return (
    <section aria-labelledby={id} className={`${classes.panel} ${classes.tripsTable}`}>
      <header className={classes.panelHead}>
        <h2 id={id} className={classes.panelTitle}>
          {title}
        </h2>
        {trips.length > 0 && <span className={classes.count}>{trips.length}</span>}
        <span className={classes.grow} />
        {description && (
          <Text size="xs" c="dimmed" visibleFrom="sm">
            {description}
          </Text>
        )}
        {action}
      </header>
      {pending && <Loader type="dots" size="sm" m="md" />}
      {!pending && trips.length === 0 && <div className={classes.empty}>{emptyText}</div>}
      {trips.length > 0 && (
        <ul className={classes.tripRows} style={{ '--trip-columns': columns } as CSSProperties}>
          {trips.map((trip) => {
            const tripEntries = entries.find((entry) => entry.trip.id === trip.id);
            const loaded = !!tripEntries?.transportations && !!tripEntries.lodgings && !!tripEntries.activities;
            const phase = tripPhase(trip).phase;
            const todos = loaded && phase !== 'past' ? tripTodos(tripEntries, []) : [];
            const gap = todos.find((todo) => todo.kind === 'nights_without_lodging');
            const nothing = loaded && !tripEntries.transportations?.length && !tripEntries.lodgings?.length;
            return (
              <li key={trip.id} className={classes.tripRow}>
                <span className={classes.swatchSmall} style={{ background: tripSwatch(trip) }} aria-hidden />
                <div className={classes.tripName}>
                  <Link to={`/trips/${trip.id}`} className={classes.tripLink}>
                    {trip.name}
                  </Link>
                  <Text size="xs" c="dimmed" truncate>
                    {(trip.destinations || [])
                      .map((d) => [d.name, d.countryName].filter(Boolean).join(', '))
                      .join(' · ')}
                  </Text>
                </div>
                <Text size="sm" className={`${classes.tripDates} surmai-numbers`}>
                  {breakBetweenDates(formatTripDates(trip))}
                </Text>
                <span className={classes.tripPhase}>
                  <Badge variant="light" color={phase === 'underway' ? 'green' : phase === 'past' ? 'gray' : undefined}>
                    {phaseLabel(trip)}
                  </Badge>
                </span>
                {showBooked && (
                  <span className={`${classes.tripBooked} surmai-numbers`}>
                    {loaded && !nothing && (
                      <>
                        <span title={t('transportation_section_name', 'Transportation')}>
                          <IconPlane size={13} aria-hidden /> {tripEntries.transportations?.length}
                        </span>
                        <span title={t('lodging_section_name', 'Lodging')}>
                          <IconBed size={13} aria-hidden /> {tripEntries.lodgings?.length}
                        </span>
                        <span title={t('activity_section_name', 'Activities')}>
                          <IconTicket size={13} aria-hidden /> {tripEntries.activities?.length}
                        </span>
                      </>
                    )}
                    {nothing && (
                      <span className={classes.warnText}>
                        <IconAlertTriangle size={13} aria-hidden /> {t('home_nothing_booked', 'nothing booked')}
                      </span>
                    )}
                    {!nothing && gap && (
                      <span className={classes.warnText}>
                        <IconAlertTriangle size={13} aria-hidden />{' '}
                        {t('home_nights_open', '{{count}} nights open', { count: gap.nights })}
                      </span>
                    )}
                  </span>
                )}
                {showSaved && (
                  <span className={classes.tripSaved}>
                    {savedTripIds?.has(trip.id) && (
                      <Text size="xs" c="dimmed" span>
                        <IconCircleCheck size={13} color="var(--mantine-color-green-filled)" aria-hidden />{' '}
                        {t('available_offline', 'Available offline')}
                      </Text>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
