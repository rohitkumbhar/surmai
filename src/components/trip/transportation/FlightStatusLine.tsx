import { Badge, VisuallyHidden } from '@mantine/core';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/transportation/FlightStatusLine.module.css';
import { arrivalZone, departureZone } from '@src/lib/bookingZones.ts';
import { LATE, statusBadge } from '@src/lib/flightStatus.ts';
import { useFlightStatus } from '@src/lib/hooks/useFlightStatus.ts';
import { getFormatTimeString } from '@src/lib/time.ts';

import type { Transportation } from '@src/types/trips.ts';

/**
 * Where a flight stands on the day it flies: on time or late, and the gate and
 * terminal to head for. Before it leaves that is the departure gate; once it is
 * in the air, the arrival. Nothing shows on other days, or without a flight
 * provider that has live data.
 */
export const FlightStatusLine = ({
  transportation,
  onDark = false,
}: {
  transportation: Transportation;
  /** On a coloured background, such as the Up next card */
  onDark?: boolean;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const status = useFlightStatus(transportation);
  if (!status) return null;

  const timeFormat = getFormatTimeString(user);
  // Provider times are UTC; show them on the clock at the airport
  const at = (value: string | undefined, timezone: string | undefined) => {
    if (!value) return undefined;
    const time = dayjs.utc(value);
    return (timezone ? time.tz(timezone) : time.local()).format(timeFormat);
  };
  const originZone = departureZone(transportation);
  const destinationZone = arrivalZone(transportation);
  const airborne = status.status === 'departed' || status.status === 'landed' || status.status === 'diverted';
  const badge = statusBadge(t, status);

  const parts = airborne
    ? [
        status.status === 'departed' &&
          at(status.estimatedArrival, destinationZone) &&
          t('flight_status_arrives', 'Arrives {{time}}', { time: at(status.estimatedArrival, destinationZone) }),
        status.arrivalGate && t('flight_status_gate', 'Gate {{gate}}', { gate: status.arrivalGate }),
        status.arrivalTerminal &&
          t('flight_status_terminal', 'Terminal {{terminal}}', { terminal: status.arrivalTerminal }),
        status.status === 'landed' &&
          status.baggageClaim &&
          t('flight_status_baggage', 'Bags at {{claim}}', { claim: status.baggageClaim }),
      ]
    : status.status === 'cancelled'
      ? []
      : [
          status.departureDelayMinutes >= LATE &&
            at(status.estimatedDeparture, originZone) &&
            t('flight_status_leaves', 'Leaves {{time}}', { time: at(status.estimatedDeparture, originZone) }),
          status.departureGate && t('flight_status_gate', 'Gate {{gate}}', { gate: status.departureGate }),
          status.departureTerminal &&
            t('flight_status_terminal', 'Terminal {{terminal}}', { terminal: status.departureTerminal }),
        ];

  return (
    <div className={`${classes.line} ${onDark ? classes.onDark : ''} surmai-numbers`} data-testid="flight-status">
      <VisuallyHidden>{t('flight_status', 'Flight status')}:</VisuallyHidden>
      <Badge
        size="sm"
        variant={onDark ? 'white' : 'light'}
        color={badge.color}
        className={onDark ? classes.whiteBadge : undefined}
      >
        {badge.label}
      </Badge>
      {parts.filter(Boolean).map((part) => (
        <span key={String(part)} className={classes.part}>
          {part}
        </span>
      ))}
      <span className={classes.muted}>
        {t('flight_status_checked', 'as of {{time}}', { time: dayjs(status.checkedAt).format(timeFormat) })}
      </span>
    </div>
  );
};
