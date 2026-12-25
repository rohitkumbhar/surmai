import { Anchor, Container, Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import classes from '@src/components/invitations/TripCollaborationInvitationCard.module.css';
import { TripCollaborationInvitationCard } from '@src/components/invitations/TripCollaborationInvitationCard.tsx';
import { Header } from '@src/components/nav/Header.tsx';
import { listInvitations } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';

import type { Invitation } from '@src/types/invitations.ts';

const Invitations = () => {
  const { data: invitations, refetch: refetchInvitations } = useQuery<Invitation[]>({
    queryKey: ['listInvitations'],
    queryFn: () => listInvitations(),
  });

  const navigate = useNavigate();
  const { t } = useTranslation();
  usePageTitle(t('invitations', t('invitations', 'Invitations')));

  return (
    <Container size={'xl'} px={0} py={'sm'}>
      <Header>
        <Text component="h1" size={'md'} fw={650}>
          {t('invitations', 'Invitations')}
        </Text>
      </Header>

      {invitations && invitations.length === 0 && (
        <div className={`${classes.list} ${classes.empty}`}>
          <Group>
            <Text size="sm">{t('no_pending_invitations', 'You do not have any pending invitations.')}</Text>
            <Anchor
              size="sm"
              mih={24}
              component="button"
              type="button"
              onClick={() => {
                navigate('/');
              }}
            >
              <Text span size="sm" fw={600}>
                {t('view_all_trips', 'View All Trips')}
              </Text>
            </Anchor>
          </Group>
        </div>
      )}
      {invitations && invitations.length > 0 && (
        <div className={classes.list}>
          {invitations?.map((invitation) => {
            return (
              <TripCollaborationInvitationCard
                invitation={invitation}
                onUpdate={refetchInvitations}
                key={invitation.id}
              />
            );
          })}
        </div>
      )}
    </Container>
  );
};

export default Invitations;