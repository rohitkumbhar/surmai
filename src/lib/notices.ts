import dayjs from 'dayjs';

import type { Notification } from '@src/types/notifications.ts';
import type { TFunction } from 'i18next';

const day = (value: unknown) => (typeof value === 'string' ? dayjs(value).format('ll') : '');

// The clock at the airport, whatever the time zone of this device
const clock = (value: unknown, format: string) => (typeof value === 'string' ? dayjs.utc(value).format(format) : '');

/** Where a flight stands, from the parts the server chose; its status line on the trip has the same words. */
const flightParts = (t: TFunction, values: Record<string, unknown>) => {
  const texts: Record<string, string> = {
    leaves: t('flight_status_leaves', 'Leaves {{time}}', values),
    leaves_late: t('flight_status_leaves_late', 'Leaves {{time}} instead of {{booked}}', values),
    gate: t('flight_status_gate', 'Gate {{gate}}', values),
    terminal: t('flight_status_terminal', 'Terminal {{terminal}}', values),
  };
  const parts = Array.isArray(values.parts) ? (values.parts as string[]) : [];
  return parts
    .map((part) => texts[part])
    .filter(Boolean)
    .join(' · ');
};

/**
 * A notification in the reader's language. The kinds are those of
 * backend/notices, and public/push-sw.js reads the same texts by their names,
 * so a new kind needs notice_<kind> and, unless the text is only a name,
 * notice_<kind>_text here. Data with a list of parts has its text made of
 * flight_status_<part> instead.
 */
export const noticeText = (t: TFunction, notice: Notification, timeFormat = 'LT'): { title: string; text: string } => {
  const data = notice.data || {};
  const values = {
    ...data,
    start: day(data.start),
    end: day(data.end),
    time: clock(data.time, timeFormat),
    booked: clock(data.booked, timeFormat),
  };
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
    case 'datasets_failed':
      return {
        title: t('notice_datasets_failed', 'A list could not be updated'),
        text: t(
          'notice_datasets_failed_text',
          'Searches use the places, airports and airlines from before. Surmai tries again when it restarts.'
        ),
      };
    case 'flight_delayed':
      return { title: t('notice_flight_delayed', '{{flight}} is delayed', values), text: flightParts(t, values) };
    case 'flight_on_time':
      return { title: t('notice_flight_on_time', '{{flight}} is back on time', values), text: flightParts(t, values) };
    case 'flight_gate':
      return { title: t('notice_flight_gate', '{{flight}}: gate {{gate}}', values), text: flightParts(t, values) };
    case 'flight_gate_changed':
      return {
        title: t('notice_flight_gate_changed', '{{flight}}: gate changed to {{gate}}', values),
        text: flightParts(t, values),
      };
    case 'flight_terminal_changed':
      return {
        title: t('notice_flight_terminal_changed', '{{flight}}: now from terminal {{terminal}}', values),
        text: flightParts(t, values),
      };
    case 'flight_reinstated':
      return {
        title: t('notice_flight_reinstated', '{{flight}} is flying after all', values),
        text: flightParts(t, values),
      };
    case 'flight_baggage':
      return {
        title: t('notice_flight_baggage', '{{flight}}: bags at {{claim}}', values),
        text: flightParts(t, values),
      };
    case 'flight_cancelled':
      return {
        title: t('notice_flight_cancelled', '{{flight}} is cancelled', values),
        text: t('notice_flight_cancelled_text', 'Ask the airline about another flight.'),
      };
    case 'flight_diverted':
      return {
        title: t('notice_flight_diverted', '{{flight}} is diverted', values),
        text: t(
          'notice_flight_diverted_text',
          'It is not landing where it was booked to. Ask the airline how to go on.'
        ),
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
