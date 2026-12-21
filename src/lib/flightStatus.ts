import type { FlightStatus } from '@src/lib/api';
import type { TFunction } from 'i18next';

/** Delays airlines count as late start at 15 minutes. */
export const LATE = 15;

const lateness = (t: TFunction, minutes: number) =>
  minutes >= 60
    ? t('flight_late_hours', '{{hours}} h {{minutes}} min', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
    : t('flight_late_minutes', '{{minutes}} min', { minutes });

/** The status word and its colour: green on time, orange late, red when it will not fly as booked. */
export const statusBadge = (t: TFunction, status: FlightStatus) => {
  switch (status.status) {
    case 'cancelled':
      return { color: 'red', label: t('flight_status_cancelled', 'Cancelled') };
    case 'diverted':
      return { color: 'red', label: t('flight_status_diverted', 'Diverted') };
    case 'landed':
      return { color: 'green', label: t('flight_status_landed', 'Landed') };
    case 'departed':
      return status.arrivalDelayMinutes >= LATE
        ? {
            color: 'orange',
            label: t('flight_status_departed_late', 'In the air, {{late}} late', {
              late: lateness(t, status.arrivalDelayMinutes),
            }),
          }
        : { color: 'blue', label: t('flight_status_departed', 'In the air') };
    default:
      return status.departureDelayMinutes >= LATE
        ? {
            color: 'orange',
            label: t('flight_status_delayed', 'Delayed {{late}}', { late: lateness(t, status.departureDelayMinutes) }),
          }
        : { color: 'green', label: t('flight_status_on_time', 'On time') };
  }
};
