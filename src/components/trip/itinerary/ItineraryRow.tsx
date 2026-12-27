import { Anchor } from '@mantine/core';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/itinerary/Itinerary.module.css';
import { getMapsLink } from '@src/lib/places.ts';

import type { EntryTone } from '@src/components/trip/DataLine.tsx';
import type { ReactNode } from 'react';

/**
 * One thing on a day of the itinerary: the time in a gutter, then what it is
 * and its details on one or two lines.
 */
export const ItineraryRow = ({
  time,
  icon,
  tone = 'primary',
  title,
  meta,
  badge,
  details,
}: {
  time?: string;
  icon: ReactNode;
  tone?: EntryTone;
  title: ReactNode;
  meta?: ReactNode;
  badge?: ReactNode;
  details?: ReactNode;
}) => (
  <div className={classes.row}>
    <span className={`${classes.time} surmai-numbers`}>{time}</span>
    <span className={classes.icon} data-tone={tone} aria-hidden>
      {icon}
    </span>
    <div className={classes.body}>
      <div className={classes.title}>{title}</div>
      {meta && <div className={classes.meta}>{meta}</div>}
      {details && <div className={classes.details}>{details}</div>}
    </div>
    {badge && <div className={classes.badge}>{badge}</div>}
  </div>
);

/** An address that opens in the person's maps app, which may be asked for something more exact. */
export const MapsLink = ({ address, query = address }: { address?: string; query?: string }) => {
  const { user } = useCurrentUser();
  if (!address || !query) return null;
  return (
    <Anchor href={getMapsLink(user, query)} target="_blank" rel="noopener noreferrer" size="xs" fw={600}>
      {address}
    </Anchor>
  );
};

/** Parts of a meta line with dots between them, skipping empty ones. */
export const MetaLine = ({ parts }: { parts: ReactNode[] }) => {
  const shown = parts.filter((part) => part !== undefined && part !== null && part !== '' && part !== false);
  return (
    <>
      {shown.map((part, index) => (
        <span key={index}>
          {index > 0 && ' · '}
          {part}
        </span>
      ))}
    </>
  );
};
