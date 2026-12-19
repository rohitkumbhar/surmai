import { Button, Card, Container, Flex, LoadingOverlay, Modal, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconMap2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { ActivityExplorerModal } from '@src/components/trip/activities/ActivityExplorerModal.tsx';
import { AddActivitiesMenu } from '@src/components/trip/activities/AddActivitiesMenu.tsx';
import { GenericActivityData } from '@src/components/trip/activities/GenericActivityData.tsx';
import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { listActivities } from '@src/lib/api';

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

  const refetchData = () => {
    return refetch().then(() => refetchTrip());
  };

  if (isPending) {
    return <LoadingOverlay visible={true} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />;
  }

  if (isError && !data) {
    throw new Error(error.message);
  }

  return (
    <Container py={'xs'} size="xl">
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

      {trip.canUpdate && (
        <Flex mih={50} gap="md" justify="flex-end" align="center" direction="row" wrap="wrap">
          {placesExplorerEnabled && !offline && (
            <Button variant="light" leftSection={<IconMap2 size={18} stroke={1.5} />} onClick={openExplorer}>
              {t('activity_explore', 'Explore things to do')}
            </Button>
          )}
          <AddActivitiesMenu
            onClick={() => {
              openForm();
            }}
          />
        </Flex>
      )}
      {
        <Stack mt={'sm'}>
          <Title order={5}>{t('activities', 'Activities')}</Title>
          {data.length === 0 && (
            <Card withBorder>
              <Text c={'dimmed'}>{t('activity_no_data', 'No Activities')}</Text>
            </Card>
          )}
          {data.map((t: Activity) => {
            return (
              <div key={t.id} id={`trip-entry-${t.id}`}>
                <GenericActivityData
                  refetch={refetchData}
                  trip={trip}
                  activity={t}
                  tripAttachments={tripAttachments}
                  expenseMap={expenseMap}
                  tripTravellers={tripTravellers}
                />
              </div>
            );
          })}
        </Stack>
      }
    </Container>
  );
};
