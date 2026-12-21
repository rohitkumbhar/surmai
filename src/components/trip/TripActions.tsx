import { ActionIcon, Button, Group, Kbd, Menu, rem } from '@mantine/core';
import {
  IconCalendar,
  IconChevronDown,
  IconDots,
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
  confirmDeleteTrip,
  downloadItineraryPdf,
  openCalendarExport,
  openCollaborators,
  openCoverImage,
  openEditTrip,
  openExportTrip,
  saveForOffline,
} from '@src/components/trip/basic/tripActions.ts';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';

import type { Trip } from '@src/types/trips.ts';

const icon = { width: rem(16), height: rem(16) };

/**
 * The trip's own actions: the ones used most are buttons, exports share one
 * short menu, and the rest sit under the dots. E edits the trip.
 */
export const TripActions = ({ trip, refetch }: { trip: Trip; refetch: () => void }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isMobile, offline } = useSurmaiContext();
  const { user } = useCurrentUser();
  const context = { trip, t, isMobile, refetch };
  const canEdit = !!trip.canUpdate && !offline;

  useShortcuts({ e: () => canEdit && openEditTrip(context) });

  return (
    <Group gap={6} wrap="nowrap">
      <Button
        size="sm"
        variant="default"
        leftSection={<IconPencil size={16} />}
        rightSection={
          isMobile ? undefined : (
            <Kbd size="xs" aria-hidden>
              E
            </Kbd>
          )
        }
        disabled={!canEdit}
        onClick={() => openEditTrip(context)}
      >
        {t('edit_trip', 'Edit Trip')}
      </Button>
      <Button
        size="sm"
        variant="default"
        leftSection={<IconUsers size={16} />}
        disabled={!canEdit}
        onClick={() => openCollaborators(context)}
        visibleFrom="sm"
      >
        {t('trip_share', 'Share')}
      </Button>
      <Menu position="bottom-end">
        <Menu.Target>
          <Button
            size="sm"
            variant="default"
            leftSection={<IconDownload size={16} />}
            rightSection={<IconChevronDown size={14} />}
            visibleFrom="sm"
          >
            {t('export', 'Export')}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {offline && <Menu.Label>{t('offline_needs_server', 'Needs a connection to your server')}</Menu.Label>}
          <Menu.Item
            disabled={offline}
            onClick={() => openExportTrip(context)}
            leftSection={<IconPackageExport style={icon} stroke={1.5} />}
          >
            {t('export_trip', 'Export Trip')}
          </Menu.Item>
          <Menu.Item
            disabled={offline}
            onClick={() => openCalendarExport(context)}
            leftSection={<IconCalendar style={icon} stroke={1.5} />}
          >
            {t('add_to_calendar', 'Add To Calendar')}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            onClick={() => downloadItineraryPdf(trip, user, 'daily')}
            leftSection={<IconFileTypePdf style={icon} stroke={1.5} />}
          >
            {t('download_daily_itinerary_pdf', 'Download Daily Itinerary (PDF)')}
          </Menu.Item>
          <Menu.Item
            onClick={() => downloadItineraryPdf(trip, user, 'full')}
            leftSection={<IconFileTypePdf style={icon} stroke={1.5} />}
          >
            {t('download_full_itinerary_pdf', 'Download Full Itinerary (PDF)')}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Menu position="bottom-end">
        <Menu.Target>
          <ActionIcon variant="default" size={36} aria-label={t('more_trip_actions', 'More trip actions')}>
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {offline && <Menu.Label>{t('offline_needs_server', 'Needs a connection to your server')}</Menu.Label>}
          {/* On a phone, Share and Export live here as well */}
          {isMobile && (
            <>
              <Menu.Item
                disabled={!canEdit}
                onClick={() => openCollaborators(context)}
                leftSection={<IconUsers style={icon} stroke={1.5} />}
              >
                {t('trip_share', 'Share')}
              </Menu.Item>
              <Menu.Item
                disabled={offline}
                onClick={() => openExportTrip(context)}
                leftSection={<IconPackageExport style={icon} stroke={1.5} />}
              >
                {t('export_trip', 'Export Trip')}
              </Menu.Item>
              <Menu.Item
                disabled={offline}
                onClick={() => openCalendarExport(context)}
                leftSection={<IconCalendar style={icon} stroke={1.5} />}
              >
                {t('add_to_calendar', 'Add To Calendar')}
              </Menu.Item>
              <Menu.Item
                onClick={() => downloadItineraryPdf(trip, user, 'full')}
                leftSection={<IconFileTypePdf style={icon} stroke={1.5} />}
              >
                {t('download_full_itinerary_pdf', 'Download Full Itinerary (PDF)')}
              </Menu.Item>
              <Menu.Divider />
            </>
          )}
          <Menu.Item
            disabled={!canEdit}
            onClick={() => openCoverImage(context)}
            leftSection={<IconPhoto style={icon} stroke={1.5} />}
          >
            {t('trip_cover_image', 'Cover Image')}
          </Menu.Item>
          <Menu.Item
            disabled={offline}
            onClick={() => saveForOffline(context)}
            leftSection={<IconDownload style={icon} stroke={1.5} />}
          >
            {t('save_offline_now', 'Save for offline')}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            color="red"
            disabled={!canEdit}
            onClick={() => confirmDeleteTrip({ ...context, onDeleted: () => navigate('/') })}
            leftSection={<IconTrash style={icon} stroke={1.5} />}
          >
            {t('delete', 'Delete')}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
};
