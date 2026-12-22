import { Button, Group, Text } from '@mantine/core';
import { IconMail } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/invitations/TripCollaborationInvitationCard.module.css';
import { invitationAction } from '@src/lib/api';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { Invitation } from '@src/types/invitations.ts';

/** An invitation to plan a trip together, as a row with its two answers. */
export const TripCollaborationInvitationCard = ({
  invitation,
  onUpdate,
}: {
  invitation: Invitation;
  onUpdate: () => void;
}) => {
  const { t } = useTranslation();
  const trip = invitation.metadata.trip;
  const sender = invitation.metadata.sender;

  const updateInvitation = (accept: boolean) => {
    invitationAction({ invitationId: invitation.id, accept: accept }).then(() => {
      showSaveSuccessNotification({
        title: t('invitations', 'Invitations'),
        message: t('invitation_updated', 'Invitation updated'),
      });

      onUpdate();
    });
  };

  const dates =
    trip.startDate && trip.endDate
      ? `${dayjs(trip.startDate).format('ll')} – ${dayjs(trip.endDate).format('ll')}`
      : undefined;

  return (
    <article className={classes.row} aria-label={trip.name}>
      <span className={classes.icon} aria-hidden>
        <IconMail size={17} stroke={1.6} />
      </span>
      <div className={classes.text}>
        <Text fw={650} size="sm">
          {trip.name}
        </Text>
        <Text size="xs" c="dimmed" className="surmai-numbers">
          {[sender?.name, dates].filter(Boolean).join(' · ')}
        </Text>
        {trip.description && (
          <Text size="sm" lineClamp={2}>
            {trip.description}
          </Text>
        )}
        {invitation.message && <blockquote className={classes.message}>{invitation.message}</blockquote>}
      </div>
      <Group gap="xs" className={classes.actions}>
        <Button size="sm" onClick={() => updateInvitation(true)}>
          {t('accept', 'Accept')}
        </Button>
        <Button size="sm" variant="default" onClick={() => updateInvitation(false)}>
          {t('reject', 'Reject')}
        </Button>
      </Group>
    </article>
  );
};
