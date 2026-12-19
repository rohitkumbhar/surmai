import { Badge, Button, Card, Group, Text } from '@mantine/core';
import { IconMail } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/home/Home.module.css';
import { invitationAction } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { Invitation } from '@src/types/invitations.ts';

/** Invitations to other people's trips, to accept or turn down from here. */
export const InvitationsCard = ({ invitations }: { invitations: Invitation[] }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string>();

  const answer = async (invitation: Invitation, accept: boolean) => {
    setBusy(invitation.id);
    try {
      await invitationAction({ invitationId: invitation.id, accept });
      showSaveSuccessNotification({
        title: t('invitations', 'Invitations'),
        message: t('invitation_updated', 'Invitation updated'),
      });
      await queryClient.invalidateQueries({ queryKey: ['listInvitations'] });
      if (accept) {
        await queryClient.invalidateQueries({ queryKey: ['upcoming_trips'] });
        await queryClient.invalidateQueries({ queryKey: ['past_trips'] });
      }
    } catch (error) {
      showErrorNotification({
        title: t('invitations', 'Invitations'),
        error,
        message: t('invitation_update_failed', 'Could not update the invitation'),
      });
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Card withBorder component="section" aria-label={t('invitations', 'Invitations')}>
      <Group justify="space-between" mb={4}>
        <Text className={classes.cardTitle}>{t('invitations', 'Invitations')}</Text>
        <Badge color="orange" variant="light">
          {invitations.length}
        </Badge>
      </Group>
      {invitations.map((invitation) => {
        const { trip, sender } = invitation.metadata;
        return (
          <div className={classes.row} key={invitation.id} style={{ alignItems: 'flex-start' }}>
            <div className={classes.icon}>
              <IconMail size={18} stroke={1.6} />
            </div>
            <div className={classes.rowText}>
              <Text fw={600} size="sm" truncate>
                {trip.name}
              </Text>
              <Text size="xs" c="dimmed" lineClamp={2}>
                {[sender?.name, trip.startDate && dayjs(trip.startDate).format('ll')].filter(Boolean).join(' · ')}
                {invitation.message ? ` · “${invitation.message}”` : ''}
              </Text>
              <Group gap="xs" mt={8}>
                <Button size="compact-sm" loading={busy === invitation.id} onClick={() => answer(invitation, true)}>
                  {t('accept', 'Accept')}
                </Button>
                <Button
                  size="compact-sm"
                  variant="default"
                  disabled={busy === invitation.id}
                  onClick={() => answer(invitation, false)}
                >
                  {t('reject', 'Reject')}
                </Button>
              </Group>
            </div>
          </div>
        );
      })}
    </Card>
  );
};
