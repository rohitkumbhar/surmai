import { Text, Title } from '@mantine/core';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { AgendaIcon } from '@src/components/home/AgendaIcon.tsx';
import classes from '@src/components/home/Home.module.css';
import { useAgendaText } from '@src/components/home/useAgendaText.ts';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { getFormatTimeString } from '@src/lib/time.ts';

import type { AgendaEvent } from '@src/lib/agenda.ts';

/** Ticks once a minute, which is as fine as the countdown goes. */
const useNow = () => {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const timer = setInterval(() => setNow(dayjs()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

export const Countdown = ({ to, daysOnly = false }: { to: dayjs.Dayjs; daysOnly?: boolean }) => {
  const { t } = useTranslation();
  const now = useNow();
  const minutes = Math.max(to.diff(now, 'minute'), 0);
  // In whole days, count calendar days, as "In 173 days" elsewhere does
  const calendarDays = Math.max(to.startOf('day').diff(now.startOf('day'), 'day'), 0);
  const units = [
    { value: Math.floor(minutes / 1440), label: t('countdown_days', 'days') },
    { value: Math.floor((minutes % 1440) / 60), label: t('countdown_hours', 'hrs') },
    { value: minutes % 60, label: t('countdown_minutes', 'min') },
  ];
  // Hide the days once they run out, but always show hours and minutes. Weeks
  // ahead, the hours are noise.
  const shown =
    units[0].value === 0
      ? units.slice(1)
      : daysOnly && units[0].value > 1
        ? [{ ...units[0], value: calendarDays }]
        : units;

  return (
    <div className={`${classes.countdown} surmai-numbers`} role="timer" aria-label={to.from(now)}>
      {shown.map((unit) => (
        <div className={classes.unit} key={unit.label}>
          <b>{unit.value}</b>
          <span>{unit.label}</span>
        </div>
      ))}
    </div>
  );
};

/** The next departure, check-in or activity, with a countdown to it. */
export const UpNextCard = ({ event }: { event: AgendaEvent }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const describe = useAgendaText();
  const text = describe(event);
  const time = dayjs(event.localTime);
  const timeFormat = getFormatTimeString(user);
  const arrival = event.transportation?.arrivalTime ? dayjs(event.transportation.arrivalTime) : undefined;

  return (
    <Link
      to={`/trips/${event.trip.id}`}
      className={classes.hero}
      aria-label={`${t('up_next', 'Up next')}: ${text.title}`}
    >
      <Text className={classes.heroEyebrow} component="div">
        {[t('up_next', 'Up next'), text.kind, event.trip.name].join(' · ')}
      </Text>

      {text.from && text.to ? (
        <div className={classes.pass}>
          <div className={classes.end}>
            <div className={classes.code}>{text.from.code}</div>
            <div className={`${classes.place} surmai-numbers`}>{time.format(timeFormat)}</div>
            {text.from.name && <div className={classes.placeName}>{text.from.name}</div>}
          </div>
          <div className={classes.path} aria-hidden>
            <span className={classes.pathIcon}>
              <AgendaIcon event={event} size={20} />
            </span>
          </div>
          <div className={classes.end} style={{ textAlign: 'right' }}>
            <div className={classes.code}>{text.to.code}</div>
            {arrival && <div className={`${classes.place} surmai-numbers`}>{arrival.format(timeFormat)}</div>}
            {text.to.name && <div className={classes.placeName}>{text.to.name}</div>}
          </div>
        </div>
      ) : (
        <Title order={2} className={classes.heroTitle}>
          {text.title}
        </Title>
      )}

      <Countdown to={event.at} />

      {event.kind === 'flight' && event.transportation && (
        <div className={classes.heroStatus}>
          <FlightStatusLine transportation={event.transportation} onDark />
        </div>
      )}

      <div className={`${classes.heroMeta} surmai-numbers`}>
        <span>{time.format('ddd, ll')}</span>
        {!text.from && <span>{time.format(timeFormat)}</span>}
        {text.subtitle && <span>{text.subtitle}</span>}
        {text.confirmation && (
          <span>
            {t('transportation_confirmation_code', 'Confirmation Code')}: {text.confirmation}
          </span>
        )}
      </div>
    </Link>
  );
};
