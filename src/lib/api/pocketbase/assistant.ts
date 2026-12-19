import { pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { AssistantDryRun } from '@src/types/assistant.ts';

export const sendTestPrompt = (prompt: string) => {
  return pbAdmin
    .send('/api/surmai/assistant/test-prompt', {
      method: 'POST',
      body: { prompt },
    })
    .then((result) => {
      return result.llmResponse;
    })
    .catch((err) => {
      return err.message || err.toString();
    });
};

export const testImapConnectivity = () => {
  return pbAdmin
    .send('/api/surmai/assistant/test-imap', {
      method: 'POST',
      body: {},
    })
    .then((result) => {
      return result.unreadEmailCount;
    });
};

export const triggerImportBookingsJob = () => {
  return pbAdmin.send('/api/surmai/assistant/import-bookings/trigger', {
    method: 'POST',
    body: {},
  });
};

// Runs a pasted email through the import assistant without saving anything.
export const dryRunAssistantEmail = (email: string, userEmail?: string): Promise<AssistantDryRun> => {
  return pbAdmin.send('/api/surmai/assistant/test', {
    method: 'POST',
    body: { email, userEmail: userEmail || '' },
  });
};
