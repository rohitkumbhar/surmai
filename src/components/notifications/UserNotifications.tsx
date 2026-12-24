import { Accordion, Badge, Box, Button, Group, Stack, Text } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { listNotifications, markNotificationAsRead, markNotificationsAsRead } from '@src/lib/api';
import { noticeLink, noticeText } from '@src/lib/notices.ts';
import { getFormatTimeString } from '@src/lib/time.ts';

import type { Notification } from '@src/types/notifications';

export const UserNotifications = () => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ['notifications'],
    queryFn: listNotifications,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const { mutate: markAsRead } = useMutation({ mutationFn: markNotificationAsRead, onSettled: refresh });
  const { mutate: markAllAsRead, isPending } = useMutation({ mutationFn: markNotificationsAsRead, onSettled: refresh });

  const unread = notifications.filter((notification) => !notification.read);
  const handleToggle = (id: string | null) => {
    if (id && unread.some((notification) => notification.id === id)) markAsRead(id);
  };

  if (notifications.length === 0) {
    return <Text c="dimmed">{t('no_notifications', 'No notifications')}</Text>;
  }

  return (
    <Stack gap="xs">
      {unread.length > 1 && (
        <Group justify="flex-end">
          <Button
            variant="subtle"
            size="compact-sm"
            loading={isPending}
            onClick={() => markAllAsRead(unread.map((notification) => notification.id))}
          >
            {t('notifications_mark_all_read', 'Mark all as read')}
          </Button>
        </Group>
      )}
      <Accordion onChange={handleToggle}>
        {notifications.map((notification) => {
          const { title, text } = noticeText(t, notification, getFormatTimeString(user));
          const link = noticeLink(notification);
          const email = notification.data?.email;
          return (
            <Accordion.Item key={notification.id} value={notification.id}>
              <Accordion.Control>
                <Group justify="space-between" wrap="nowrap">
                  <Box miw={0}>
                    <Text fw={notification.read ? 400 : 700} style={{ overflowWrap: 'anywhere' }}>
                      {title}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {notification.sender} • {dayjs(notification.created).fromNow()}
                    </Text>
                  </Box>
                  {!notification.read && (
                    <Badge color="blue" size="sm" style={{ flexShrink: 0 }}>
                      {t('new', 'New')}
                    </Badge>
                  )}
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="xs" align="flex-start">
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {text}
                  </Text>
                  {typeof email === 'string' && email && (
                    <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                      {t('notice_email', 'Email: {{subject}}', { subject: email })}
                    </Text>
                  )}
                  {link && (
                    <Button component={Link} to={link} size="compact-sm" variant="light">
                      {link === '/invitations'
                        ? t('notice_open_invitations', 'See invitations')
                        : t('open_trip', 'Open trip')}
                    </Button>
                  )}
                  {notification.expiry && !notification.kind?.startsWith('flight_') && (
                    <Text size="xs" c="dimmed">
                      {t('expires_at', 'Expires at')}: {dayjs(notification.expiry).format('LLL')}
                    </Text>
                  )}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          );
        })}
      </Accordion>
    </Stack>
  );
};
