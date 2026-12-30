import { IconAnchor } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { cruiseDayTexts } from '@src/components/trip/itinerary/cruiseDayTexts.ts';
import { ItineraryRow, MetaLine } from '@src/components/trip/itinerary/ItineraryRow.tsx';

import type { Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';
import type { ReactNode } from 'react';

/** What a cruise does on a day: a port with its times, a day at sea, or leaving and coming back. */
export const CruiseLine = ({
  cruise,
  day,
  travellers,
}: {
  cruise: Transportation;
  day: Dayjs;
  travellers: ReactNode;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  return cruiseDayTexts((key, fallback, options) => t(key, fallback, options || {}), cruise, day, user).map((row, index) => (
    <ItineraryRow
      key={index}
      time={row.time}
      icon={<IconAnchor size={15} stroke={1.6} />}
      title={row.title}
      meta={<MetaLine parts={row.meta} />}
      details={row.type === 'departs' ? travellers : undefined}
    />
  ));
};
