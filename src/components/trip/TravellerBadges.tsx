import { Badge, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useState } from 'react';

import { TravellerProfileModal } from '@src/components/traveller/TravellerProfileModal.tsx';

import type { TravellerProfile } from '@src/types/trips.ts';

export const TravellerBadges = ({
  travellerIds,
  tripTravellers,
}: {
  travellerIds?: string[];
  tripTravellers: TravellerProfile[];
}) => {
  const [modalOpened, { open: openModal, close: closeModal }] = useDisclosure(false);
  const [selectedProfile, setSelectedProfile] = useState<TravellerProfile | null>(null);

  if (!travellerIds || travellerIds.length === 0) {
    return null;
  }

  const travellers = tripTravellers.filter((t) => travellerIds.includes(t.id));

  if (travellers.length === 0) {
    return null;
  }

  return (
    <>
      {travellers.map((traveller) => (
        <UnstyledButton
          key={traveller.id}
          onClick={() => {
            setSelectedProfile(traveller);
            openModal();
          }}
        >
          <Badge variant="light" size="lg" tt="none" fw={600} style={{ cursor: 'pointer' }}>
            {traveller.legalName}
          </Badge>
        </UnstyledButton>
      ))}

      {selectedProfile && <TravellerProfileModal profile={selectedProfile} opened={modalOpened} onClose={closeModal} />}
    </>
  );
};
