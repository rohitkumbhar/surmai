import { Badge } from '@mantine/core';
import { IconTicket } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { whereToFind } from '@src/components/places/placeAddress.ts';
import { ItineraryRow, MapsLink, MetaLine } from '@src/components/trip/itinerary/ItineraryRow.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { formatTime } from '@src/lib/time.ts';

import type { Activity, TravellerProfile } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export const ActivityLine = ({
  activity,
  day,
  tripTravellers = [],
}: {
  activity: Activity;
  day: Dayjs;
  tripTravellers?: TravellerProfile[];
}) => {
  const { user } = useCurrentUser();
  const { t } = useTranslation();
  const where = whereToFind(activity);
  const startsToday = dayjs(activity.startDate).startOf('day').isSame(day);
  const endsToday = activity.endDate ? dayjs(activity.endDate).startOf('day').isSame(day) : false;

  return (
    <ItineraryRow
      time={startsToday ? formatTime(activity.startDate, user) : undefined}
      icon={<IconTicket size={15} stroke={1.6} />}
      tone="teal"
      title={activity.name}
      badge={
        activity.metadata?.isDraft && (
          <Badge color="orange" size="sm" variant="light">
            {t('activity_draft', 'Draft')}
          </Badge>
        )
      }
      meta={
        <MetaLine
          parts={[
            activity.address && <MapsLink address={where.label} query={where.query} />,
            endsToday &&
              activity.endDate &&
              t('itinerary_until', 'until {{time}}', { time: formatTime(activity.endDate, user) }),
          ]}
        />
      }
      details={<TravellerBadges travellerIds={activity.travellers} tripTravellers={tripTravellers} />}
    />
  );
};
