import { Accordion } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { ActivitiesPanel } from '@src/components/trip/activities/ActivitiesPanel';
import { BasicInfo } from '@src/components/trip/basic/BasicInfo';
import { LodgingPanel } from '@src/components/trip/lodging/LodgingPanel';
import { TransportationPanel } from '@src/components/trip/transportation/TransportationPanel';
import { scrollBehavior } from '@src/lib/motion.ts';

import type { Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips';

const SECTIONS = ['basic_info', 'transportation', 'lodging', 'activities'];

/**
 * The whole trip on one page: every section opens with it, and each can fold
 * away.
 */
export const OrganizationTab = ({
  trip,
  expenseMap,
  tripAttachments,
  tripTravellers = [],
  refetchTrip,
}: {
  trip: Trip;
  tripAttachments: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  refetchTrip: () => void;
}) => {
  const [open, setOpen] = useState<string[]>(SECTIONS);

  // A link from the trip map or the home page scrolls to the entry
  const [searchParams] = useSearchParams();
  const entryId = searchParams.get('entry');
  useEffect(() => {
    if (!entryId) {
      return;
    }
    let tries = 0;
    const timer = setInterval(() => {
      const element = document.getElementById(`trip-entry-${entryId}`);
      if (element || ++tries > 40) {
        clearInterval(timer);
        element?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      }
    }, 100);
    return () => clearInterval(timer);
  }, [entryId]);

  const panelProps = { trip, tripAttachments, expenseMap, tripTravellers, refetchTrip };

  return (
    <Accordion order={2} chevronPosition="left" variant="separated" multiple value={open} onChange={setOpen} mt="sm">
      <BasicInfo trip={trip} refetch={refetchTrip} />
      <TransportationPanel {...panelProps} />
      <LodgingPanel {...panelProps} />
      <ActivitiesPanel {...panelProps} />
    </Accordion>
  );
};
