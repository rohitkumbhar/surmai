import { Accordion, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ListSection } from '@src/components/trip/notes/ListSection.tsx';
import { TripNotes } from '@src/components/trip/notes/TripNotes.tsx';
import { useFolds } from '@src/components/trip/notes/useFolds.ts';
import { useTripLists } from '@src/components/trip/notes/useTripLists.ts';
import { listActivities } from '@src/lib/api';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { LIST_KINDS } from '@src/lib/tripLists.ts';

import type { Activity, ListKind, TravellerProfile, Trip } from '@src/types/trips.ts';

const NOTES = 'notes';
const PARTS = [...LIST_KINDS, NOTES];

/**
 * The Notes tab: a to-do list, a packing list and a list of ideas, and a page
 * for everything else. Each folds away. A list nothing was added to starts
 * folded, and someone who may only read the trip does not see it at all; they
 * can tick what is theirs.
 */
export const NotesTab = ({
  trip,
  tripTravellers,
  refetch,
}: {
  trip: Trip;
  tripTravellers: TravellerProfile[];
  refetch: () => void;
}) => {
  const { t } = useTranslation();
  const lists = useTripLists(trip.id);
  const { data: activities } = useQuery<Activity[]>({
    queryKey: ['listActivities', trip.id],
    queryFn: () => listActivities(trip.id),
  });

  const hasItems = (kind: string) => !!lists.items?.some((item) => item.kind === kind);
  const folds = useFolds(trip.id, PARTS, (part) => part === NOTES || hasItems(part));

  // A copy saved by an earlier version, opened offline, has no lists
  const unavailable = !lists.items && lists.error;
  const kinds: ListKind[] = unavailable ? [] : LIST_KINDS.filter((kind) => trip.canUpdate || hasItems(kind));

  return (
    <>
      {unavailable && (
        <Text size="sm" c="dimmed" mt="sm">
          {lists.error instanceof NotSavedError
            ? t('lists_not_saved', 'The lists of this trip are not saved on this device yet.')
            : t('lists_failed', 'Could not load the lists of this trip. Try again later.')}
        </Text>
      )}
      <Accordion
        order={2}
        chevronPosition="left"
        variant="separated"
        multiple
        value={folds.open}
        onChange={folds.setOpen}
        // Keeps notes being written while their section is folded
        keepMountedMode="display-none"
        mt="sm"
      >
        {kinds.map((kind) => (
          <ListSection
            key={kind}
            kind={kind}
            trip={trip}
            lists={lists}
            travellers={tripTravellers}
            activityIds={activities && new Set(activities.map((activity) => activity.id))}
            onUsed={() => folds.unfold(kind)}
          />
        ))}
        <TripNotes value={NOTES} trip={trip} refetch={refetch} onEdit={() => folds.unfold(NOTES)} />
      </Accordion>
    </>
  );
};
