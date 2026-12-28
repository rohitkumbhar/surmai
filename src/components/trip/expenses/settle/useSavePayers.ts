import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { refreshQueries } from '@src/components/offline/refreshTrips.ts';
import { updateExpense } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { Settlement } from '@src/components/trip/expenses/settle/useSettleUp.ts';
import type { Trip } from '@src/types/trips.ts';

/** Saves the chosen payers, one after the other, and keeps the ones that could not be saved. */
export const useSavePayers = (trip: Trip, { chosen, missing, setChosen }: Settlement) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(0);

  const save = async () => {
    setSaving(true);
    const failed: Record<string, string> = {};
    let error: unknown;
    let done = 0;
    for (const { expense } of missing) {
      const paidBy = chosen[expense.id];
      if (!paidBy) continue;
      try {
        await updateExpense(expense.id, { paidBy }, trip.id);
        done += 1;
      } catch (err) {
        failed[expense.id] = paidBy;
        error = err;
      }
    }
    await refreshQueries(queryClient, { queryKey: ['listExpenses', trip.id] });
    setChosen(failed);
    setSaved(done);
    setSaving(false);
    if (error) {
      showSaveErrorNotification({
        error,
        title: t('settle_save_failed', 'Some payers could not be saved. They are still in the list.'),
      });
    }
    return !error;
  };

  return { save, saving, saved };
};
