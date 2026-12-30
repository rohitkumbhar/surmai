import { Anchor, Card, Group, Progress, Text, UnstyledButton } from '@mantine/core';
import { IconAnchor, IconBed } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { AgendaIcon } from '@src/components/home/AgendaIcon.tsx';
import classes from '@src/components/home/Home.module.css';
import { useAgendaText } from '@src/components/home/useAgendaText.ts';
import { cruiseDayTexts } from '@src/components/trip/itinerary/cruiseDayTexts.ts';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { eventsOnDay, stayOnNight } from '@src/lib/agenda.ts';
import { isCruise } from '@src/lib/cruise.ts';
import { getFormatTimeString } from '@src/lib/time.ts';
import { tripDays, tripPhase } from '@src/lib/tripPhase.ts';

import type { AgendaEvent, TripEntries } from '@src/lib/agenda.ts';

/** A trip under way, one day at a time, starting with today. */
export const TripNowCard = ({ entries, agenda }: { entries: TripEntries; agenda: AgendaEvent[] }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const describe = useAgendaText();
  const { trip } = entries;
  const today = dayjs().startOf('day');
  const days = tripDays(trip);
  const [selected, setSelected] = useState(() => today.format('YYYY-MM-DD'));
  const selectedDay = days.find((day) => day.format('YYYY-MM-DD') === selected) || today;
  const phase = tripPhase(trip);
  const events = eventsOnDay(agenda, trip.id, selectedDay);
  const stay = stayOnNight(entries.lodgings, selectedDay);
  // Leaving and coming back are on the agenda already; the ports in between are not
  const ports = (entries.transportations || [])
    .filter(isCruise)
    .flatMap((cruise) => cruiseDayTexts((key, fallback, options) => t(key, fallback, options || {}), cruise, selectedDay, user))
    .filter((row) => row.type === 'port');
  const timeFormat = getFormatTimeString(user);

  return (
    <Card withBorder component="section" aria-label={t('happening_now', 'Happening now')}>
      <Group justify="space-between" wrap="nowrap" mb={6}>
        <Text className={classes.cardTitle} truncate>
          {t('happening_now', 'Happening now')} · {trip.name}
        </Text>
        <Anchor
          component={Link}
          to={`/trips/${trip.id}#itinerary`}
          size="sm"
          fw={600}
          style={{ flexShrink: 0 }}
          className={classes.cardLink}
        >
          {t('open_trip', 'Open trip')} →
        </Anchor>
      </Group>
      {phase.phase === 'underway' && (
        <Progress
          value={(phase.day / phase.totalDays) * 100}
          size="sm"
          radius="xl"
          mb="sm"
          aria-label={t('trip_day_of', 'Day {{day}} of {{total}}', { day: phase.day, total: phase.totalDays })}
        />
      )}

      <div className={`${classes.days} surmai-numbers`} role="group" aria-label={t('trip_days', 'Trip days')}>
        {days.map((day) => {
          const key = day.format('YYYY-MM-DD');
          const isToday = day.isSame(today, 'day');
          return (
            <UnstyledButton
              key={key}
              aria-pressed={key === selected}
              className={classes.day}
              data-past={day.isBefore(today) || undefined}
              data-today={isToday || undefined}
              data-selected={key === selected || undefined}
              onClick={() => setSelected(key)}
            >
              <span>{isToday ? t('today', 'Today') : day.format('ddd')}</span>
              <b>{day.format('D')}</b>
            </UnstyledButton>
          );
        })}
      </div>

      {events.length === 0 && !stay && ports.length === 0 && (
        <Text size="sm" c="dimmed" py="xs">
          {t('nothing_planned_today', 'Nothing planned for this day.')}
        </Text>
      )}
      {events.map((event) => {
        const text = describe(event);
        return (
          <div className={classes.row} key={event.id}>
            <div className={classes.icon}>
              <AgendaIcon event={event} />
            </div>
            <div className={classes.rowText}>
              <Text fw={600} size="sm" truncate>
                {text.title}
              </Text>
              {text.subtitle && (
                <Text size="xs" c="dimmed" truncate>
                  {text.subtitle}
                </Text>
              )}
              {event.kind === 'flight' && event.transportation && (
                <FlightStatusLine transportation={event.transportation} />
              )}
            </div>
            <Text size="sm" c="dimmed" className="surmai-numbers" style={{ whiteSpace: 'nowrap' }}>
              {dayjs(event.localTime).format(timeFormat)}
            </Text>
          </div>
        );
      })}
      {ports.map((port, index) => (
        <div className={classes.row} key={`port-${index}`}>
          <div className={classes.icon}>
            <IconAnchor size={18} stroke={1.6} />
          </div>
          <div className={classes.rowText}>
            <Text fw={600} size="sm" truncate>
              {port.title}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {port.meta.join(' · ')}
            </Text>
          </div>
          <Text size="sm" c="dimmed" className="surmai-numbers" style={{ whiteSpace: 'nowrap' }}>
            {port.time}
          </Text>
        </div>
      ))}
      {stay && (
        <div className={classes.row}>
          <div className={classes.icon}>
            <IconBed size={18} stroke={1.6} />
          </div>
          <div className={classes.rowText}>
            <Text fw={600} size="sm" truncate>
              {t('staying_at', 'Staying at {{name}}', { name: stay.name })}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {[stay.address, stay.confirmationCode].filter(Boolean).join(' · ')}
            </Text>
          </div>
        </div>
      )}
    </Card>
  );
};
