import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { createListItem, deleteListItem, listTripListItems, updateListItem } from '@src/lib/api';
import { SAVED_EVENT, showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { newRecordId } from '@src/lib/offline/outbox.ts';

import type { ListItemValues } from '@src/lib/api';
import type { ListKind, TripListItem } from '@src/types/trips.ts';

export const tripListsQuery = (tripId: string) => ({
  queryKey: ['listTripListItems', tripId],
  queryFn: () => listTripListItems(tripId),
});

type Write = {
  save: () => Promise<unknown>;
  /** What the lists look like with the change, to show it at once */
  apply: (items: TripListItem[]) => TripListItem[];
};

/**
 * A trip's lists and the ways to change them. A change shows right away and is
 * saved behind it, one after the other, so that ticking off a whole list is as
 * quick as tapping.
 */
export const useTripLists = (tripId: string) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = tripListsQuery(tripId);
  const { queryKey } = query;
  const { data: items, error } = useQuery<TripListItem[]>(query);

  const { mutateAsync } = useMutation({
    mutationKey: queryKey,
    scope: { id: queryKey.join('/') },
    mutationFn: ({ save }: Write) => save(),
    onMutate: async ({ apply }) => {
      // An answer from before the change would undo it on screen
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<TripListItem[]>(queryKey, (current) => current && apply(current));
    },
    onSuccess: () => {
      window.dispatchEvent(new Event(SAVED_EVENT));
    },
    onError: (failure) =>
      showSaveErrorNotification({ error: failure, title: t('list_save_failed', 'Unable to save the list') }),
    onSettled: () => {
      // Read again once, after the last change is in
      if (queryClient.isMutating({ mutationKey: queryKey }) <= 1) void queryClient.invalidateQueries({ queryKey });
    },
  });

  /** Tells whether the change was saved. The person has been told when it was not. */
  const write = (change: Write) =>
    mutateAsync(change).then(
      () => true,
      () => false
    );

  return {
    items,
    error,
    add: (values: ListItemValues & { kind: ListKind; name: string }) => {
      const id = newRecordId();
      const entry = { position: Date.now(), ...values };
      const created = new Date().toISOString().replace('T', ' ');
      return write({
        save: () => createListItem(tripId, entry, id),
        apply: (current) =>
          [...current, { ...entry, id, trip: tripId, created, updated: created } as TripListItem].sort(
            (a, b) => (a.position || 0) - (b.position || 0)
          ),
      });
    },
    update: (itemId: string, values: ListItemValues) =>
      write({
        save: () => updateListItem(tripId, itemId, values),
        apply: (current) => current.map((item) => (item.id === itemId ? { ...item, ...values } : item)),
      }),
    remove: (itemId: string) =>
      write({
        save: () => deleteListItem(tripId, itemId),
        apply: (current) => current.filter((item) => item.id !== itemId),
      }),
  };
};

export type TripLists = ReturnType<typeof useTripLists>;
