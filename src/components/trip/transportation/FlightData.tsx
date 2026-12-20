import { Box, Divider, Grid, Group, HoverCard, Modal, rem, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconInfoCircle, IconPlaneInflight } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { DataLine } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { TimezoneInfo } from '@src/components/util/TimezoneInfo.tsx';
import { deleteTransportation, deleteTransportationAttachment } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { formatDateTime } from '@src/lib/time.ts';

import type { Attachment, Expense, Transportation, TravellerProfile, Trip } from '@src/types/trips.ts';

export const FlightData = ({
  trip,
  transportation,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  transportation: Transportation;
  refetch: () => void;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { user } = useCurrentUser();
  const [flightFormOpened, { open: openFlightForm, close: closeFlightForm }] = useDisclosure(false);

  const transportationAttachments = tripAttachments?.filter((attachment) =>
    transportation.attachmentReferences?.includes(attachment.id)
  );

  // Get expense from map, handle null/undefined cases
  const expense = transportation.expenseId ? expenseMap.get(transportation.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={transportation.id}
      link={transportation.link}
      onEdit={() => {
        openFlightForm();
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_flight', 'Delete Flight'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteTransportation(transportation.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('transportation_section_name', 'Transportation'),
                message: t('flight_deleted', 'Flight from {{origin}} to {{destination}} has been deleted', {
                  origin: transportation.origin,
                  destination: transportation.destination,
                }),
              });
              refetch();
            });
          },
        });
      }}
    >
      <Modal
        opened={flightFormOpened}
        size="xl"
        fullScreen={isMobile}
        title={t('transportation_edit_flight', 'Edit Flight')}
        onClose={closeFlightForm}
      >
        <FlightForm
          transportation={transportation}
          exitingAttachments={transportationAttachments}
          expenseMap={expenseMap}
          trip={trip}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetch();
            closeFlightForm();
          }}
          onCancel={() => {
            closeFlightForm();
          }}
        />
      </Modal>
      <Grid align={'top'} p={'xs'} grow={false}>
        <Grid.Col span={{ base: 12, sm: 12, md: 1, lg: 1 }} p={'md'}>
          <Box component="div" visibleFrom={'md'}>
            <Tooltip label={t(`transportation_flight`, 'Flight')}>
              <IconPlaneInflight
                size={'var(--mantine-font-size-xs)'}
                stroke={0.5}
                style={{
                  color: 'var(--mantine-primary-color-6)',
                  width: rem(50),
                  height: rem(50),
                }}
              />
            </Tooltip>
          </Box>
          <Box component="div" hiddenFrom={'md'}>
            <Title size={'lg'}>{t(`transportation_flight`, 'Flight')}</Title>
            <Divider mt={'5px'} />
          </Box>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('transportation_from', 'From')}
          </Text>
          {!transportation.metadata.origin && <Text size="md">{transportation.origin}</Text>}
          {transportation.metadata.origin && (
            <HoverCard withArrow width={200} shadow="lg">
              <HoverCard.Target>
                <Group>
                  <Text size="md">
                    {transportation.origin}
                    &nbsp;
                    <IconInfoCircle size={12} />
                  </Text>
                </Group>
              </HoverCard.Target>
              <HoverCard.Dropdown>
                <Stack>
                  <Text size="md">{transportation.metadata.origin.name}</Text>
                  <TimezoneInfo timezone={transportation.metadata.origin.timezone} />
                </Stack>
              </HoverCard.Dropdown>
            </HoverCard>
          )}
          <Text size="xs">{formatDateTime(transportation.departureTime, user)}</Text>
          <Text size="xs">{transportation.metadata.originAddress}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('transportation_to', 'To')}
          </Text>

          {!transportation.metadata.destination && <Text size="md">{transportation.destination}</Text>}
          {transportation.metadata.destination && (
            <HoverCard withArrow width={200} shadow="md">
              <HoverCard.Target>
                <Group>
                  <Text size="md">
                    {transportation.destination}
                    &nbsp;
                    <IconInfoCircle size={12} />
                  </Text>
                </Group>
              </HoverCard.Target>
              <HoverCard.Dropdown>
                <Stack>
                  <Text size="md">{transportation.metadata.destination.name}</Text>
                  <TimezoneInfo timezone={transportation.metadata.destination.timezone} />
                </Stack>
              </HoverCard.Dropdown>
            </HoverCard>
          )}
          <Text size="xs">{formatDateTime(transportation.arrivalTime, user)}</Text>
          <Text size="xs">{transportation.metadata.destinationAddress}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('flight_number', 'Flight Number')}
          </Text>
          <Group gap={1}>
            <Text size="md">{transportation.metadata.flightNumber || 'Unknown'}</Text>
          </Group>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('transportation_airline', 'Airline')}
          </Text>
          <Group gap={1}>
            <Text size="md">{transportation.metadata.provider?.name || transportation.metadata.provider}</Text>
          </Group>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="sm" c={'dimmed'}>
            {t('transportation_confirmation_code', 'Confirmation Code')}
          </Text>
          <Text size="md">{transportation.metadata.reservation || ''}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('seats', 'Seats')}
          </Text>
          <Text size="md">{transportation.metadata.seats || ''}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 5, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('cost', 'Cost')}
          </Text>
          <Text size="md">{formatCost(expense?.cost)}</Text>
        </Grid.Col>
      </Grid>
      <TravellerBadges travellerIds={transportation.travellers} tripTravellers={tripTravellers} />
      {transportation.metadata.notes && transportation.metadata.notes != '' && (
        <>
          <Divider />
          <Text size="sm" p="sm" style={{'white-space': 'pre-wrap'}}>
            {transportation.metadata.notes}
          </Text>
        </>
      )}
      {transportationAttachments && (
        <Attachments
          onDelete={(attachmentId) =>
            deleteTransportationAttachment(transportation.id, attachmentId).then(() => refetch())
          }
          attachments={transportationAttachments}
        />
      )}
    </DataLine>
  );
};
