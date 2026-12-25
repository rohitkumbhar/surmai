import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { isFileSaved } from '@src/lib/offline/savedData.ts';

import type { Attachment } from '@src/types/trips.ts';

export const uploadAttachments = (tripId: string, files: File[]): Promise<Attachment[]> => {
  if (files.length === 0) {
    return Promise.resolve([]);
  }

  const batch = pb.createBatch();

  files.map((f) => {
    const formData = new FormData();
    formData.append('file', f);
    formData.append('trip', tripId);
    formData.append('name', f.name);
    batch.collection('trip_attachments').create(formData);
  });

  return batch.send().then((result) => {
    return result.map((r) => r.body as Attachment) as unknown as Attachment[];
  });
};

export const fetchTripAttachments = (tripId: string): Promise<Attachment[]> => {
  return pb
    .collection('trip_attachments')
    .getList(1, 100, {
      filter: `trip="${tripId}"`,
      sort: '-created',
    })
    .then((result) => result.items as unknown as Attachment[]);
};

export const getTripAttachments = (tripId: string): Promise<Attachment[]> => {
  return readTripPart(tripId, 'attachments', () => fetchTripAttachments(tripId));
};

/**
 * A file's name with its type. The name is free text and may have lost its
 * extension when it was renamed; the stored file keeps it.
 */
export const attachmentFileName = ({ name, file }: Pick<Attachment, 'name' | 'file'>) => {
  const extension = /\.[a-z0-9]+$/i.exec(file || '')?.[0] || '';
  return name.toLowerCase().endsWith(extension.toLowerCase()) ? name : `${name}${extension}`;
};

/** Gives a file a clearer name; the file itself is unchanged. */
export const renameAttachment = (attachmentId: string, name: string): Promise<Attachment> => {
  return pb.collection('trip_attachments').update<Attachment>(attachmentId, { name });
};

export const deleteAttachment = (attachmentId: string) => {
  return pb.collection('trip_attachments').delete(attachmentId);
};

// A token opens files for three minutes; one is used again for the first of them
const TOKEN_REUSED_FOR = 60_000;
let held: { token: string; user?: string; until: number } | undefined;

const fileToken = async () => {
  const user = pb.authStore.record?.id;
  if (!held || held.user !== user || held.until < Date.now()) {
    held = { token: await pb.files.getToken(), user, until: Date.now() + TOKEN_REUSED_FOR };
  }
  return held.token;
};

/** The address of a document with a token, without which the server does not give it out. */
export const withFileToken = async (url: string) => {
  const address = new URL(url);
  address.searchParams.set('token', await fileToken());
  return address.href;
};

/**
 * The address to open a document with, right away: the token in it does not
 * last. A document saved on this device opens from there, without one.
 */
export const openableFileUrl = async (url: string) => {
  if (await isFileSaved(url)) return url;
  // Without a server there is no token, and the viewer says it cannot open the file
  return withFileToken(url).catch(() => url);
};

export const getHtmlFile = async (url: string) => {
  try {
    const response = await fetch(url);

    // Check if the request was successful
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.text();
  } catch (error) {
    console.error('Error fetching file:', error);
    throw error;
  }
};
