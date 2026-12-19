import { Anchor, Box, Divider, Grid, Modal, rem, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconHome } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { DataLine } from '@src/components/trip/DataLine.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { GenericLodgingForm } from '@src/components/trip/lodging/GenericLodgingForm.tsx';
import { typeIcons } from '@src/components/trip/lodging/typeIcons.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { deleteLodging, deleteLodgingAttachments } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';
import { getMapsLink } from '@src/lib/places.ts';
import { formatDate, formatTime } from '@src/lib/time.ts';

import type { Attachment, Expense, Lodging, TravellerProfile, Trip } from '@src/types/trips.ts';

export const GenericLodgingData = ({
  trip,
  lodging,
  refetch,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
}: {
  trip: Trip;
  lodging: Lodging;
  refetch: () => void;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
}) => {
  const { t, i18n } = useTranslation();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const { isMobile } = useSurmaiContext();
  // @ts-expect-error Icon type
  const TypeIcon = typeIcons[lodging.type] || IconHome;
  const { user } = useCurrentUser();

  const attachments = tripAttachments?.filter((attachment) => {
    return lodging.attachmentReferences?.includes(attachment.id);
  });

  // Get expense from map, handle null/undefined cases
  const expense = lodging.expenseId ? expenseMap.get(lodging.expenseId) : undefined;

  return (
    <DataLine
      trip={trip}
      recordId={lodging.id}
      link={lodging.link}
      onEdit={() => {
        openForm();
      }}
      onDelete={() => {
        openConfirmModal({
          title: t('delete_lodging', 'Delete Lodging'),
          confirmProps: { color: 'red' },
          children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
          labels: {
            confirm: t('delete', 'Delete'),
            cancel: t('cancel', 'Cancel'),
          },
          onCancel: () => {},
          onConfirm: () => {
            deleteLodging(lodging.id, trip.id).then(() => {
              showDeleteNotification({
                title: t('lodging_section_name', 'Lodging'),
                message: t('lodging_deleted', 'Lodging at {{name}} has been deleted', { name: lodging.name }),
              });
              refetch();
            });
          },
        });
      }}
    >
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('lodging_edit_' + lodging.type, 'Edit Lodging')}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericLodgingForm
          type={lodging.type}
          lodging={lodging}
          exitingAttachments={attachments}
          trip={trip}
          tripTravellers={tripTravellers}
          expenseMap={expenseMap}
          onSuccess={() => {
            refetch();
            closeForm();
          }}
          onCancel={() => {
            closeForm();
          }}
        />
      </Modal>
      <Grid align={'top'} p={'xs'} grow={false}>
        <Grid.Col span={{ base: 12, sm: 12, md: 1, lg: 1 }} p={'md'}>
          <Box component="div" visibleFrom={'md'}>
            <Tooltip label={t(`lodging_${lodging.type}`, lodging.type)}>
              <TypeIcon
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
            <Title size={'lg'}>{t(`lodging_${lodging.type}`, lodging.type)}</Title>
            <Divider mt={'5px'} />
          </Box>
        </Grid.Col>

        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_check_in', 'Check-In')}
          </Text>
          <Text size="md">{`${formatDate(i18n.language, lodging.startDate)}`}</Text>
          <Text size="md">{`${formatTime(lodging.startDate, user)}`}</Text>
        </Grid.Col>

        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_check_out', 'Check-Out')}
          </Text>
          <Text size="md">{`${formatDate(i18n.language, lodging.endDate)}`}</Text>
          <Text size="md">{`${formatTime(lodging.endDate, user)}`}</Text>
        </Grid.Col>

        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_name', 'Name')}
          </Text>
          <Text size="md">{lodging.name}</Text>
          <Text size="xs">{lodging.metadata?.place?.name}</Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_address', 'Address')}
          </Text>

          {lodging.address && (
            <Anchor href={getMapsLink(user, lodging.address)} target={'_blank'} c={'var(--mantine-primary-color-6)">'}>
              <Text size="md">{lodging.address} </Text>
            </Anchor>
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 1.5 }}>
          <Text size="xs" c={'dimmed'}>
            {t('lodging_confirmation_code', 'Confirmation Code')}
          </Text>
          <Text size="md">{lodging.confirmationCode || ''}</Text>
        </Grid.Col>

        <Grid.Col span={{ base: 12, sm: 6, md: 2, lg: 2 }}>
          <Text size="xs" c={'dimmed'}>
            {t('cost', 'Cost')}
          </Text>
          <Text size="md">{formatCost(expense?.cost)}</Text>
        </Grid.Col>
      </Grid>
      <TravellerBadges travellerIds={lodging.travellers} tripTravellers={tripTravellers} />
      {lodging.metadata?.notes && lodging.metadata.notes != '' && (
        <>
          <Divider />
          <Text size="sm" p="sm" style={{ 'white-space': 'pre-wrap' }}>
            {lodging.metadata.notes}
          </Text>
        </>
      )}
      {attachments && (
        <Attachments
          attachments={attachments}
          onDelete={async (attachmentId) => {
            await deleteLodgingAttachments(lodging.id, attachmentId);
            return refetch();
          }}
        />
      )}
    </DataLine>
  );
};
