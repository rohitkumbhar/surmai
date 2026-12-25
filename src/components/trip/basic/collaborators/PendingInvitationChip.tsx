import { ActionIcon, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconMail, IconX } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/basic/Chip.module.css';
import { cancelTripInvitation } from '@src/lib/api';
import { showDeleteNotification, showErrorNotification } from '@src/lib/notifications.tsx';

import type { PendingInvitation } from '@src/types/invitations.ts';

/** Someone invited to plan the trip who has not answered yet, beside those who have joined. */
export const PendingInvitationChip = ({ tripId, invitation }: { tripId: string; invitation: PendingInvitation }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const email = invitation.recipientEmail;
  const title = t('cancel_invitation', 'Cancel invitation');

  const cancel = () =>
    cancelTripInvitation(tripId, invitation.id)
      .then(() =>
        showDeleteNotification({
          title,
          message: t('invitation_cancelled', 'The invitation to {{email}} has been cancelled', { email }),
        })
      )
      .catch((error) =>
        showErrorNotification({
          error,
          title,
          message: t('invitation_not_cancelled', 'The invitation could not be cancelled'),
        })
      )
      .finally(() => {
        // One that could not be cancelled may have been accepted in the meantime
        queryClient.invalidateQueries({ queryKey: ['listTripInvitations', tripId] });
        queryClient.invalidateQueries({ queryKey: ['listCollaborators', tripId] });
      });

  return (
    <div className={classes.chip} data-pending>
      <IconMail size={16} stroke={1.6} style={{ marginLeft: 6, flexShrink: 0 }} aria-hidden />
      <div className={classes.chipText}>
        <Text size="sm" fw={600} lh={1.3} truncate title={email}>
          {email}
        </Text>
        <Text size="xs" c="dimmed" lh={1.3} truncate>
          {invitation.expiresOn
            ? t('invited_until', 'Invited · expires {{date}}', { date: dayjs(invitation.expiresOn).format('ll') })
            : t('invited', 'Invited')}
        </Text>
      </div>
      <ActionIcon
        size="sm"
        variant="subtle"
        color="gray"
        className={classes.remove}
        aria-label={t('cancel_invitation_to', 'Cancel invitation to {{email}}', { email })}
        onClick={() =>
          openConfirmModal({
            title,
            confirmProps: { color: 'red' },
            children: (
              <Text size="sm">
                {t('cancel_invitation_confirm', '{{email}} will not be able to join this trip with it.', { email })}
              </Text>
            ),
            labels: { confirm: title, cancel: t('keep_invitation', 'Keep it') },
            onConfirm: cancel,
          })
        }
      >
        <IconX size={14} />
      </ActionIcon>
    </div>
  );
};
