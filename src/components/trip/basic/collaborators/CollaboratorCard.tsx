import { ActionIcon, Avatar, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconX } from '@tabler/icons-react';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/basic/Chip.module.css';
import { AlbumsOfUserNote } from '@src/components/trip/photos/AlbumNotes.tsx';
import { useRefreshAlbums } from '@src/components/trip/photos/useTripPhotos.ts';
import { deleteCollaborator, getAttachmentUrl } from '@src/lib/api';

import type { User } from '@src/types/auth.ts';
import type { Trip } from '@src/types/trips.ts';

export const CollaboratorButton = forwardRef<
  HTMLDivElement,
  {
    trip: Trip;
    user: User;
    onSave: () => void;
  }
>((props, ref) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const refreshAlbums = useRefreshAlbums();
  const { trip, user, onSave } = props;
  const { name, avatar } = user;
  return (
    <div ref={ref}>
      <div className={classes.chip}>
        <Avatar
          key={name}
          name={name}
          src={avatar ? getAttachmentUrl(user, avatar) : null}
          color="initials"
          size={24}
        />
        <span className={classes.chipText}>
          <Text size="sm" fw={600} span>
            {user.name}
          </Text>{' '}
          <Text size="xs" c="dimmed" span>
            {user.email}
          </Text>
        </span>
        {trip.canUpdate && !offline && (
          <ActionIcon
            size="sm"
            variant="subtle"
            color="gray"
            className={classes.remove}
            aria-label={t('delete_collaborator', 'Delete Collaborator')}
            onClick={() => {
              openConfirmModal({
                title: t('delete_collaborator', 'Delete Collaborator'),
                confirmProps: { color: 'red' },
                children: (
                  <>
                    <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>
                    <AlbumsOfUserNote trip={trip} user={user} />
                  </>
                ),
                labels: {
                  confirm: t('delete', 'Delete'),
                  cancel: t('cancel', 'Cancel'),
                },
                onCancel: () => {},
                onConfirm: () => {
                  deleteCollaborator(trip.id, user.id).then(() => {
                    // The server takes the albums they added off the trip
                    void refreshAlbums(trip.id);
                    onSave();
                  });
                },
              });
            }}
          >
            <IconX size={14} />
          </ActionIcon>
        )}
      </div>
    </div>
  );
});
