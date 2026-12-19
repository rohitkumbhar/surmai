import { ActionIcon, Avatar, Card, Group, rem, Stack, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconTrash } from '@tabler/icons-react';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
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
  const { trip, user, onSave } = props;
  const { name, avatar } = user;
  return (
    <div ref={ref}>
      <Card withBorder radius="md" padding={'sm'} style={{ width: rem(300), cursor: 'pointer' }}>
        <Group wrap="nowrap">
          <Avatar key={name} name={name} src={avatar ? getAttachmentUrl(user, avatar) : null} color="initials" />
          <Stack gap={0} style={{ flex: 1 }}>
            <Text size="sm" fw={500}>
              {user.name}
            </Text>
            <Text size="xs" c="dimmed">
              {user.email}
            </Text>
          </Stack>
          {trip.canUpdate && !offline && (
            <ActionIcon
              size={'xs'}
              variant="subtle"
              aria-label={t('delete_collaborator', 'Delete Collaborator')}
              c={'red'}
              onClick={() => {
                openConfirmModal({
                  title: t('delete_collaborator', 'Delete Collaborator'),
                  confirmProps: { color: 'red' },
                  children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
                  labels: {
                    confirm: t('delete', 'Delete'),
                    cancel: t('cancel', 'Cancel'),
                  },
                  onCancel: () => {},
                  onConfirm: () => {
                    deleteCollaborator(trip.id, user.id).then(() => {
                      onSave();
                    });
                  },
                });
              }}
            >
              <IconTrash stroke={1.5} />
            </ActionIcon>
          )}
        </Group>
      </Card>
    </div>
  );
});
