import dayjs from 'dayjs';

import type { Notification } from '@src/types/notifications.ts';
import type { TFunction } from 'i18next';

const day = (value: unknown) => (typeof value === 'string' ? dayjs(value).format('ll') : '');

/**
 * A notification in the reader's language. The kinds are those of
 * backend/notices, and public/push-sw.js reads the same texts by their names,
 * so a new kind needs notice_<kind> and, unless the text is only a name,
 * notice_<kind>_text here.
 */
export const noticeText = (t: TFunction, notice: Notification): { title: string; text: string } => {
  const data = notice.data || {};
  const values = { ...data, start: day(data.start), end: day(data.end) };
  const count = Number(data.count) || 0;
  const asSaved = { title: notice.subject, text: notice.message || notice.text };

  switch (notice.kind) {
    case 'invitation':
      return { ...asSaved, title: t('notice_invitation', '{{person}} invited you to a trip', values) };
    case 'invitation_accepted':
      return {
        title: t('notice_invitation_accepted', '{{person}} joined {{trip}}', values),
        text: t('notice_invitation_accepted_text', 'They can now see and edit the trip.'),
      };
    case 'invitation_declined':
      return { ...asSaved, title: t('notice_invitation_declined', '{{person}} declined your invitation', values) };
    case 'bookings_imported':
      return {
        title: t('notice_bookings_imported', '{{count}} bookings added to {{trip}}', { count: count, trip: data.trip }),
        text: t('notice_bookings_imported_text', 'From an email you sent to Surmai.'),
      };
    case 'bookings_unmatched':
      return {
        title: t('notice_bookings_unmatched', 'No trip found for {{count}} bookings', { count: count }),
        text: data.start
          ? t(
              'notice_bookings_unmatched_dates',
              'None of your trips covers {{start}} to {{end}}. Add the trip, then send the email again.',
              values
            )
          : t(
              'notice_bookings_unmatched_text',
              'None of your trips covers their dates. Add the trip, then send the email again.'
            ),
      };
    case 'bookings_unsaved':
      return {
        title: t('notice_bookings_unsaved', '{{count}} bookings could not be saved', { count: count }),
        text: t(
          'notice_bookings_unsaved_text',
          'Something went wrong with an email you sent to Surmai. Add them by hand.'
        ),
      };
    case 'import_failed':
      return {
        title: t('notice_import_failed', 'An email could not be read'),
        text: t('notice_import_failed_text', 'Its bookings are not on your trips yet. Surmai keeps trying.'),
      };
    case 'import_empty':
      return {
        title: t('notice_import_empty', 'No booking found in your email'),
        text: t('notice_import_empty_text', 'Nothing was added to your trips.'),
      };
    default:
      // An announcement, in the words of whoever wrote it
      return asSaved;
  }
};

/** Used only by the service worker, for the message that shows whether they arrive. */
export const testNoticeText = (t: TFunction) => ({
  title: t('notice_test', 'Notifications are on'),
  text: t('notice_test_text', 'This is what a notification from Surmai looks like.'),
});

/** Where a notification leads: only ever a page of this app. */
export const noticeLink = (notice: Pick<Notification, 'link'>) =>
  notice.link && /^\/(?![/\\])/.test(notice.link) ? notice.link : undefined;
