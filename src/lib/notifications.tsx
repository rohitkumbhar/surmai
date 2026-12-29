import { notifications } from '@mantine/notifications';
import { IconCheck, IconInfoCircle, IconTrash, IconX } from '@tabler/icons-react';
import { ClientResponseError } from 'pocketbase';

import i18n from '@src/lib/i18n.ts';

export const showInfoNotification = ({ title, message }: { title: string; message: string }) => {
  notifications.show({
    title,
    message,
    withCloseButton: true,
    icon: <IconInfoCircle size={18} />,
    withBorder: true,
    color: 'blue',
  });
};

/** Sent on the window when something was saved, for what waits on that. */
export const SAVED_EVENT = 'surmai:saved';

export const showSaveSuccessNotification = ({ title, message }: { title: string; message: string }) => {
  window.dispatchEvent(new Event(SAVED_EVENT));
  notifications.show({
    title,
    message,
    withCloseButton: true,
    icon: <IconCheck size={18} />,
    withBorder: true,
    color: 'green',
  });
};

export const showDeleteNotification = ({ title, message }: { title: string; message: string }) => {
  notifications.show({
    title,
    message,
    withCloseButton: true,
    icon: <IconTrash size={18} />,
    withBorder: true,
    color: 'red',
  });
};

export const showErrorNotification = ({ title, message, error }: { title: string; message: string; error: any }) => {
  // figure out how to show this cleanly in the bubble
  console.log(error);

  notifications.show({
    title,
    message,
    icon: <IconX size={18} />,
    withCloseButton: true,
    withBorder: true,
    variant: 'error',
    color: 'red',
  });
};

/** Tells the user that a save did not happen, and whether the server was reachable. */
export const showSaveErrorNotification = ({ title, error }: { title: string; error: unknown }) => {
  // PocketBase reports a request that never got a response as status 0
  const unreachable = error instanceof ClientResponseError && error.status === 0;

  showErrorNotification({
    title,
    error,
    message: unreachable
      ? i18n.t('save_failed_unreachable', 'Your changes were not saved. The server could not be reached.')
      : i18n.t('save_failed', 'Your changes were not saved. Please try again.'),
  });
};

export const showLoadingNotification = ({ title, message }: { title: string; message: string }): string => {
  return notifications.show({
    title,
    message,
    withCloseButton: true,
    withBorder: true,
    loading: true,
    // It stays until clearLoadingNotification puts the result in its place
    autoClose: false,
  });
};

export const clearLoadingNotification = ({
  id,
  title,
  message,
  failed = false,
}: {
  id: string;
  title: string;
  message: string;
  failed?: boolean;
}) => {
  notifications.update({
    id,
    title,
    message,
    icon: failed ? <IconX size={18} /> : <IconCheck size={18} />,
    color: failed ? 'red' : undefined,
    withCloseButton: true,
    withBorder: true,
    loading: false,
    autoClose: !failed,
  });
};
