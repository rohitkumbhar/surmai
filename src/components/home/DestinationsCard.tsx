import { Text } from '@mantine/core';
import { IconMapPin } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/home/Home.module.css';
import { calculateTimezoneDifference, getFormatTimeString } from '@src/lib/time.ts';

import type { Trip } from '@src/types/trips.ts';

/** Where the next trip goes, with the time there now and how far off it is. */
export const DestinationsCard = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const destinations = trip.destinations || [];
  if (destinations.length === 0) return null;

  return (
    <section className={classes.panel} aria-labelledby="destinations-title">
      <header className={classes.panelHead}>
        <h2 id="destinations-title" className={classes.panelTitle}>
          {t('home_where_going', 'Where you are going')}
        </h2>
      </header>
      {destinations.map((destination) => {
        let local: string | undefined;
        let offset: string | undefined;
        if (destination.timezone) {
          try {
            local = dayjs().tz(destination.timezone).format(getFormatTimeString(user));
            const hours = -calculateTimezoneDifference(user, destination.timezone);
            offset =
              hours === 0
                ? t('tz_same_as_you', 'same time as you')
                : hours > 0
                  ? t('tz_ahead_of_you', '{{hours}} h ahead of you', { hours: Math.abs(hours) })
                  : t('tz_behind_you', '{{hours}} h behind you', { hours: Math.abs(hours) });
          } catch {
            local = undefined;
          }
        }
        return (
          <div key={destination.id} className={classes.panelRow}>
            <div className={`${classes.icon} ${classes.teal}`}>
              <IconMapPin size={16} stroke={1.6} />
            </div>
            <div className={classes.rowText}>
              <Text size="sm" fw={600}>
                {destination.name}
              </Text>
              <Text size="xs" c="dimmed">
                {[destination.stateName, destination.countryName].filter(Boolean).join(', ')}
              </Text>
            </div>
            {local && (
              <div className={`${classes.rowEnd} surmai-numbers`}>
                <Text size="sm" fw={650}>
                  {local}
                </Text>
                <Text size="xs" c="dimmed">
                  {offset}
                </Text>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
};
