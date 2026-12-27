import { openConfirmModal, openContextModal } from '@mantine/modals';

import {
  deleteTrip,
  listActivities,
  listLodgings,
  listTransportations,
  listTripListItems,
  listTripTravellerProfiles,
  uploadTripCoverImage,
} from '@src/lib/api';
import { showDeleteNotification, showErrorNotification, showInfoNotification } from '@src/lib/notifications.tsx';
import { canSaveFiles } from '@src/lib/offline/savedData.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';

import type { User } from '@src/types/auth.ts';
import type { Trip } from '@src/types/trips.ts';
import type { TFunction } from 'i18next';

// What a trip can do, shared by the trip band and the inline links on the
// Organization tab (Assign travelers, Invite, Set budget).

type Context = { trip: Trip; t: TFunction; isMobile?: boolean; refetch: () => void };

export const openEditTrip = ({ trip, t, isMobile, refetch }: Context) =>
  openContextModal({
    modal: 'editBasicInfoForm',
    title: t('edit_trip', 'Edit Trip'),
    radius: 'md',
    size: 'auto',
    withCloseButton: false,
    fullScreen: isMobile,
    innerProps: { trip, onSave: () => refetch() },
  });

export const openCoverImage = ({ trip, t, isMobile, refetch }: Context) =>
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
        uploadTripCoverImage(trip.id, uploadedImage).then(() => refetch());
      },
    },
  });

export const openPhotoAlbums = ({ trip, t, isMobile }: Omit<Context, 'refetch'>) =>
  openContextModal({
    modal: 'photoAlbumsModal',
    title: t('photo_album', 'Photo album'),
    radius: 'md',
    size: 'lg',
    withCloseButton: true,
    fullScreen: isMobile,
    innerProps: { trip },
  });

export const openCollaborators = ({ trip, t, isMobile, refetch }: Context) =>
  openContextModal({
    modal: 'collaboratorsForm',
    title: t('trip_invite_collaborators', 'Invite Collaborators'),
    radius: 'md',
    withCloseButton: false,
    fullScreen: isMobile,
    size: 'auto',
    innerProps: { trip, onSave: () => refetch() },
  });

export const openExportTrip = ({ trip, t, isMobile }: Omit<Context, 'refetch'>) =>
  openContextModal({
    modal: 'exportTripModal',
    title: t('trip_export', 'Export Trip Data'),
    withCloseButton: true,
    fullScreen: isMobile,
    size: 'lg',
    innerProps: { trip },
  });

export const openCalendarExport = ({ trip, t, isMobile }: Omit<Context, 'refetch'>) =>
  openContextModal({
    modal: 'exportTripCalendarModal',
    title: t('download_icalendar', 'Download iCalendar File'),
    withCloseButton: true,
    fullScreen: isMobile,
    size: 'lg',
    innerProps: { trip },
  });

export const saveForOffline = ({ trip, t }: Pick<Context, 'trip' | 't'>) =>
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

const loadPdfGenerator = () => import('@src/components/trip/itinerary/pdfGenerator.ts');

export const downloadItineraryPdf = async (trip: Trip, user: User | undefined) => {
  const [transportations, lodgings, activities, tripTravellers, listItems] = await Promise.all([
    listTransportations(trip.id),
    listLodgings(trip.id),
    listActivities(trip.id),
    listTripTravellerProfiles(trip.travellers || []),
    // Saved by an earlier version, a trip has no lists offline; the rest still prints
    listTripListItems(trip.id).catch(() => []),
  ]);
  const { downloadItinerary } = await loadPdfGenerator();
  downloadItinerary(trip, transportations, lodgings, activities, user, tripTravellers, listItems);
};

export const confirmDeleteTrip = ({
  trip,
  t,
  refetch,
  onDeleted,
}: Pick<Context, 'trip' | 't' | 'refetch'> & { onDeleted: () => void }) =>
  openConfirmModal({
    title: t('delete_trip', 'Delete Trip'),
    confirmProps: { color: 'red' },
    children: t('deletion_confirmation', 'This action cannot be undone.'),
    labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
    onCancel: () => {},
    onConfirm: () => {
      deleteTrip(trip.id).then(() => {
        showDeleteNotification({
          title: t('trip_deleted', 'Trip Deleted'),
          message: t('trip_deleted_detail', 'Trip {{name}} has been deleted', { name: trip.name }),
        });
        refetch();
        onDeleted();
      });
    },
  });
