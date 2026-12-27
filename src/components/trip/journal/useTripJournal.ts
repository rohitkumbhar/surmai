import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { createJournalNote, deleteJournalNote, listTripJournal, updateJournalNote } from '@src/lib/api';
import { SAVED_EVENT, showSaveErrorNotification } from '@src/lib/notifications.tsx';

/** The notes of a trip's journal and the ways to change them. */
export const useTripJournal = (tripId: string) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = ['listTripJournal', tripId];
  const { data: notes } = useQuery({ queryKey, queryFn: () => listTripJournal(tripId) });

  const { mutateAsync } = useMutation({
    mutationFn: (save: () => Promise<unknown>) => save(),
    onSuccess: async () => {
      window.dispatchEvent(new Event(SAVED_EVENT));
      void queryClient.invalidateQueries({ queryKey: ['tripsWithMyNotes'] });
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) =>
      showSaveErrorNotification({ error, title: t('journal_save_failed', 'Unable to save the journal') }),
  });

  /** Tells whether the change was saved. The person has been told when it was not. */
  const write = (save: () => Promise<unknown>) =>
    mutateAsync(save).then(
      () => true,
      () => false
    );

  return {
    notes,
    add: (day: string, text: string) => write(() => createJournalNote(tripId, day, text)),
    update: (noteId: string, text: string) => write(() => updateJournalNote(tripId, noteId, text)),
    remove: (noteId: string) => write(() => deleteJournalNote(tripId, noteId)),
  };
};

export type TripJournal = ReturnType<typeof useTripJournal>;
