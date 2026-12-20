import { Button, Menu, rem, Text } from '@mantine/core';
import { openConfirmModal, openContextModal } from '@mantine/modals';
import {
  IconCalendar,
  IconChevronDown,
  IconDownload,
  IconFileTypePdf,
  IconPackageExport,
  IconPencil,
  IconPhoto,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import {
  deleteTrip,
  listActivities,
  listLodgings,
  listTransportations,
  listTripTravellerProfiles,
  uploadTripCoverImage,
} from '@src/lib/api';
import { showDeleteNotification, showErrorNotification, showInfoNotification } from '@src/lib/notifications.tsx';
import { canSaveFiles } from '@src/lib/offline/savedData.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';


const loadPdfGenerator = () => import('@src/components/trip/itinerary/pdfGenerator.ts');

import type { Trip } from '@src/types/trips.ts';

export const BasicInfoMenu = ({ trip, refetch }: { trip: Trip; refetch: () => void }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isMobile, offline } = useSurmaiContext();
  const { user } = useCurrentUser();

  return (
    <Menu>
      <Menu.Target>
        <Button rightSection={<IconChevronDown style={{ width: rem(18), height: rem(18) }} stroke={1.5} />} pr={12}>
          {t('actions', 'Actions')}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {offline && <Menu.Label>{t('offline_needs_server', 'Needs a connection to your server')}</Menu.Label>}
        <Menu.Item
          disabled={!trip.canUpdate || offline}
          onClick={() => {
            openContextModal({
              modal: 'editBasicInfoForm',
              title: t('edit_trip', 'Edit Trip'),
              radius: 'md',
              size: 'auto',
              withCloseButton: false,
              fullScreen: isMobile,
              innerProps: {
                trip: trip,
                onSave: () => {
                  refetch();
                },
              },
            });
          }}
          leftSection={<IconPencil style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('edit', 'Edit')}
        </Menu.Item>
        <Menu.Item
          disabled={!trip.canUpdate || offline}
          onClick={() => {
            openContextModal({
              modal: 'uploadImageForm',
              title: t('trip_add_cover_image', 'Add Cover Image'),
              radius: 'md',
              withCloseButton: false,
              size: 'auto',
              fullScreen: isMobile,
              innerProps: {
                aspectRatio: 1920 / 800,
                saveUploadedImage: (uploadedImage: File | Blob) => {
                  uploadTripCoverImage(trip.id, uploadedImage).then(() => {
                    refetch();
                  });
                },
              },
            });
          }}
          leftSection={<IconPhoto style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('trip_cover_image', 'Cover Image')}
        </Menu.Item>
        <Menu.Item
          disabled={!trip.canUpdate || offline}
          onClick={() => {
            openContextModal({
              modal: 'collaboratorsForm',
              title: t('trip_invite_collaborators', 'Invite Collaborators'),
              radius: 'md',
              withCloseButton: false,
              fullScreen: isMobile,
              size: 'auto',
              innerProps: {
                trip: trip,
                onSave: () => {
                  refetch();
                },
              },
            });
          }}
          leftSection={<IconUsers style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('trip_collaborators', 'Collaborators')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          disabled={offline}
          onClick={() => {
            saveTrip(trip.id)
              .then((saved) => {
                if (saved.missingFiles > 0 && !canSaveFiles()) {
                  showInfoNotification({
                    title: t('offline_access', 'Offline Access'),
                    message: t(
                      'offline_access_without_files',
                      'Data for {{tripName}} has been added to the cache, but not its documents: browsers only save files for sites opened over HTTPS.',
                      { tripName: trip.name }
                    ),
                  });
                  return;
                }
                if (saved.missingFiles > 0) throw new Error('Some files could not be downloaded');
                showInfoNotification({
                  title: t('offline_access', 'Offline Access'),
                  message: t('offline_access_enabled', 'Data for {{tripName}} has been added to the cache', {
                    tripName: trip.name,
                  }),
                });
              })
              .catch((err) => {
                showErrorNotification({
                  error: err,
                  title: t('offline_access', 'Offline Access'),
                  message: t('offline_access_failed', 'Data for {{tripName}} could not added to the cache', {
                    tripName: trip.name,
                  }),
                });
              });
          }}
          leftSection={<IconDownload style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('save_offline_now', 'Save for offline')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          disabled={offline}
          onClick={() => {
            openContextModal({
              modal: 'exportTripModal',
              title: t('trip_export', 'Export Trip Data'),
              withCloseButton: true,
              fullScreen: isMobile,
              size: 'lg',
              innerProps: {
                trip: trip,
              },
            });
          }}
          leftSection={<IconPackageExport style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('export_trip', 'Export Trip')}
        </Menu.Item>
        <Menu.Item
          disabled={offline}
          onClick={() => {
            openContextModal({
              modal: 'exportTripCalendarModal',
              title: t('download_icalendar', 'Download iCalendar File'),
              withCloseButton: true,
              fullScreen: isMobile,
              size: 'lg',
              innerProps: {
                trip: trip,
              },
            });
          }}
          leftSection={<IconCalendar style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('add_to_calendar', 'Add To Calendar')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          onClick={async () => {
            const [transportations, lodgings, activities, tripTravellers] = await Promise.all([
              listTransportations(trip.id),
              listLodgings(trip.id),
              listActivities(trip.id),
              listTripTravellerProfiles(trip.travellers || []),
            ]);
            const { downloadDailyItinerary } = await loadPdfGenerator();
            downloadDailyItinerary(trip, transportations, lodgings, activities, user, tripTravellers);
          }}
          leftSection={<IconFileTypePdf style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('download_daily_itinerary_pdf', 'Download Daily Itinerary (PDF)')}
        </Menu.Item>
        <Menu.Item
          onClick={async () => {
            const [transportations, lodgings, activities, tripTravellers] = await Promise.all([
              listTransportations(trip.id),
              listLodgings(trip.id),
              listActivities(trip.id),
              listTripTravellerProfiles(trip.travellers || []),
            ]);
            const { downloadFullItinerary } = await loadPdfGenerator();
            downloadFullItinerary(trip, transportations, lodgings, activities, user, tripTravellers);
          }}
          leftSection={<IconFileTypePdf style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('download_full_itinerary_pdf', 'Download Full Itinerary (PDF)')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          c={'red'}
          disabled={!trip.canUpdate || offline}
          onClick={() => {
            openConfirmModal({
              title: t('delete_trip', 'Delete Trip'),
              confirmProps: { color: 'red' },
              children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
              labels: {
                confirm: t('delete', 'Delete'),
                cancel: t('cancel', 'Cancel'),
              },
              onCancel: () => {},
              onConfirm: () => {
                deleteTrip(trip.id).then(() => {
                  showDeleteNotification({
                    title: t('trip_deleted', 'Trip Deleted'),
                    message: t('trip_deleted_detail', 'Trip {{name}} has been deleted', { name: trip.name }),
                  });
                  refetch();
                  navigate('/');
                });
              },
            });
          }}
          leftSection={<IconTrash style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
        >
          {t('delete', 'Delete')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};
