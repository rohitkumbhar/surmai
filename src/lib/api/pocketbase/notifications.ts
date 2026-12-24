import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase';

import type { Notification, Announcement } from '@src/types/notifications';

export const listNotifications = async () => {
  return await pb.collection('notifications').getFullList<Notification>({
    sort: '-created',
    // The server removes those that are over once a day, which is late for a flight
    filter: 'expiry = "" || expiry > @now',
  });
};

export const markNotificationAsRead = async (id: string) => {
  return await pb.collection('notifications').update(id, {
    read: true,
  });
};

export const markNotificationsAsRead = (ids: string[]) => Promise.all(ids.map(markNotificationAsRead));

export const createAnnouncement = async (announcement: Partial<Announcement>) => {
  return await pbAdmin.collection('announcements').create(announcement);
};

export const listAnnouncements = async () => {
  return await pb.collection('announcements').getFullList<Announcement>({
    sort: '-created',
  });
};
