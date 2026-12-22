import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';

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
