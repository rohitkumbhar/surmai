import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import type { TravellerProfile } from '@src/types/trips.ts';

/** Who booked an entry and who paid for it, as far as that is known. */
export const BookingPeople = ({
  bookedBy,
  paidBy,
  tripTravellers,
}: {
  bookedBy?: string;
  paidBy?: string;
  tripTravellers: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const nameOf = (id: string) =>
    tripTravellers.find((traveller) => traveller.id === id)?.legalName || t('list_other_traveller', 'Another traveler');
  const parts = [
    bookedBy && t('booked_by_name', 'Booked by {{name}}', { name: nameOf(bookedBy) }),
    paidBy && t('paid_by_name', 'Paid by {{name}}', { name: nameOf(paidBy) }),
  ].filter(Boolean);

  if (parts.length === 0) return null;
  return (
    <Text size="xs" c="dimmed">
      {parts.join(' · ')}
    </Text>
  );
};
