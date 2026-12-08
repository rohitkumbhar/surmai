import { notifications } from '@mantine/notifications';
import { ClientResponseError } from 'pocketbase';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

vi.mock('@src/lib/i18n.ts', () => ({ default: { t: (key: string) => key } }));

describe('showSaveErrorNotification', () => {
  afterEach(() => vi.restoreAllMocks());

  const messageFor = (error: unknown) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const show = vi.spyOn(notifications, 'show').mockImplementation(() => '');
    showSaveErrorNotification({ title: 'title', error });
    return show.mock.calls[0][0].message;
  };

  it('says the server could not be reached when there was no response', () => {
    expect(messageFor(new ClientResponseError({ status: 0 }))).toBe('save_failed_unreachable');
  });

  it('reports a plain save failure when the server rejected the request', () => {
    expect(messageFor(new ClientResponseError({ status: 400 }))).toBe('save_failed');
  });
});
