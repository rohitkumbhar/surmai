import { ActionIcon, Button, Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconMap2, IconPlus, IconTicket } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { ActivityExplorerModal } from '@src/components/trip/activities/ActivityExplorerModal.tsx';
import { GenericActivityData } from '@src/components/trip/activities/GenericActivityData.tsx';
import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { AddTypeButtons, SectionEmpty, SectionItem, SectionRows } from '@src/components/trip/Section.tsx';
import { listActivities } from '@src/lib/api';
import { duplicateOf } from '@src/lib/duplicate.ts';
import { atTime, useAddFromLink } from '@src/lib/hooks/useAddFromLink.ts';

import type { Activity, Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

export const ActivitiesPanel = ({
  trip,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  refetchTrip,
}: {
  trip: Trip;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  refetchTrip: () => void;
}) => {
  const { t } = useTranslation();
  const tripId = trip.id;
  const { isPending, isError, data, error, refetch } = useQuery<Activity[]>({
    queryKey: ['listActivities', tripId],
    queryFn: () => listActivities(tripId || ''),
  });

  const { isMobile, placesExplorerEnabled, offline } = useSurmaiContext();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const [explorerOpened, { open: openExplorer, close: closeExplorer }] = useDisclosure(false);

  // What a new activity starts from: a copy of another, or a day from a link
  const [prefill, setPrefill] = useState<Activity | undefined>(undefined);
  const addEntry = (from?: Activity) => {
    setPrefill(from);
    openForm();
  };

  useAddFromLink('activity', !isPending, !!trip.canUpdate, ({ from }) =>
    addEntry({ startDate: atTime(from, '10:00'), endDate: atTime(from, '12:00') } as Activity)
  );

  const refetchData = () => {
    return refetch().then(() => refetchTrip());
  };

  if (isError && !data) {
    throw new Error(error.message);
  }

  return (
    <SectionItem
      value="activities"
      icon={<IconTicket size={18} stroke={1.6} />}
      title={t('activity_section_name', 'Activities')}
      count={data?.length}
      loading={isPending}
      actions={
        trip.canUpdate && (
          <>
            {placesExplorerEnabled && !offline && isMobile && (
              <ActionIcon
                size="lg"
                variant="subtle"
                aria-label={t('activity_explore', 'Explore things to do')}
                onClick={openExplorer}
              >
                <IconMap2 size={18} stroke={1.6} />
              </ActionIcon>
            )}
            {placesExplorerEnabled && !offline && !isMobile && (
              <Button
                size="compact-sm"
                variant="subtle"
                leftSection={<IconMap2 size={15} stroke={1.6} />}
                onClick={openExplorer}
              >
                {t('activity_explore', 'Explore things to do')}
              </Button>
            )}
            <AddTypeButtons
              items={[{ type: 'activity', label: t('activity_label', 'Activity'), icon: <IconPlus size={15} /> }]}
              onAdd={() => addEntry()}
            />
          </>
        )
      }
    >
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('activity_add_new', 'Add Activity')}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericActivityForm
          activity={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData();
            closeForm();
          }}
          onCancel={() => {
            closeForm();
          }}
        />
      </Modal>

      {placesExplorerEnabled && (
        <ActivityExplorerModal trip={trip} opened={explorerOpened} onClose={closeExplorer} onSuccess={refetchData} />
      )}

      {data?.length === 0 && (
        <SectionEmpty>{t('activity_none', 'Nothing planned yet. Add an activity above.')}</SectionEmpty>
      )}
      <SectionRows>
        {(data || []).map((activity: Activity) => (
          <div key={activity.id} id={`trip-entry-${activity.id}`}>
            <GenericActivityData
              refetch={refetchData}
              trip={trip}
              activity={activity}
              tripAttachments={tripAttachments}
              expenseMap={expenseMap}
              tripTravellers={tripTravellers}
              onDuplicate={() => addEntry(duplicateOf(activity))}
            />
          </div>
        ))}
      </SectionRows>
    </SectionItem>
  );
};
