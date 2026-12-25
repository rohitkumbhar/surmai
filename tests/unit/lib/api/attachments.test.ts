import { beforeEach, describe, expect, it, vi } from 'vitest';

import { bodyOf, createMockPocketBase, listCall } from '@tests/unit/helpers/pocketbase';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
  pocketBaseClients: { user: client.pb, admin: client.pbAdmin },
}));

const api = await import('@src/lib/api/pocketbase/attachments');

const attachments = () => client.collection('trip_attachments');

beforeEach(() => client.reset());

describe('uploadAttachments', () => {
  it('sends every file in one batch, tagged with the trip', async () => {
    attachments().create
      .mockResolvedValueOnce({ id: 'a1', name: 'one.pdf' })
      .mockResolvedValueOnce({ id: 'a2', name: 'two.pdf' });

    const uploaded = await api.uploadAttachments('t1', [
      new File(['one'], 'one.pdf'),
      new File(['two'], 'two.pdf'),
    ]);

    expect(client.pb.createBatch).toHaveBeenCalledTimes(1);
    expect(uploaded.map((a) => a.id)).toEqual(['a1', 'a2']);

    expect(attachments().create.mock.calls).toHaveLength(2);
    const first = bodyOf<FormData>(attachments().create);
    expect(first.get('trip')).toBe('t1');
    expect(first.get('name')).toBe('one.pdf');
    expect(first.get('file')).toBeInstanceOf(File);
  });

  it('does not open a batch for an empty list', async () => {
    expect(await api.uploadAttachments('t1', [])).toEqual([]);
    expect(client.pb.createBatch).not.toHaveBeenCalled();
  });
});

describe('getTripAttachments', () => {
  it('filters to the trip, newest first', async () => {
    await api.getTripAttachments('t1');

    const { page, perPage, options } = listCall(attachments().getList);
    expect(page).toBe(1);
    expect(perPage).toBe(100);
    expect(options.filter).toBe('trip="t1"');
    expect(options.sort).toBe('-created');
  });
});

describe('deleteAttachment', () => {
  it('deletes the named attachment', async () => {
    await api.deleteAttachment('a1');

    expect(attachments().delete).toHaveBeenCalledWith('a1');
  });
});

describe('attachmentFileName', () => {
  it('gives a renamed file its type back', () => {
    const file = 'ticket_x8f2k1.png';
    expect(api.attachmentFileName({ name: 'Boarding pass', file })).toBe('Boarding pass.png');
    expect(api.attachmentFileName({ name: 'ticket.PNG', file })).toBe('ticket.PNG');
    expect(api.attachmentFileName({ name: 'Gate v1.2', file })).toBe('Gate v1.2.png');
    expect(api.attachmentFileName({ name: 'notes', file: 'notes_abc' })).toBe('notes');
  });
});

describe('openableFileUrl', () => {
  const url = 'http://localhost/api/files/trip_attachments/a1/ticket.pdf';
  const { getToken } = client.pb.files;

  it('falls back to the plain address without a server, and reuses a token only for the same user', async () => {
    getToken.mockRejectedValueOnce(new Error('offline'));
    expect(await api.openableFileUrl(url)).toBe(url);

    getToken.mockResolvedValueOnce('first').mockResolvedValueOnce('second');
    expect(await api.openableFileUrl(url)).toBe(`${url}?token=first`);
    expect(await api.openableFileUrl(url)).toBe(`${url}?token=first`);

    client.pb.authStore.record = { id: 'someone else' };
    expect(await api.openableFileUrl(url)).toBe(`${url}?token=second`);
  });
});
