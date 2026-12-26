import { ActionIcon, Indicator } from '@mantine/core';
import { IconBell } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser';
import { listNotifications } from '@src/lib/api';

import type { Notification } from '@src/types/notifications';

export const NotificationIndicator = () => {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ['notifications'],
    queryFn: listNotifications,
    enabled: !!user,
  });

  const newNotificationsCount = notifications.filter((n) => !n.read).length;

  return (
    <Indicator
      inline
      label={newNotificationsCount}
      size={20}
      disabled={newNotificationsCount === 0}
      offset={4}
      withBorder
    >
      <ActionIcon variant="subtle" onClick={() => navigate('/profile#notifications')} title={t('notifications', 'Notifications')}>
        <IconBell size={24} />
      </ActionIcon>
    </Indicator>
  );
};
