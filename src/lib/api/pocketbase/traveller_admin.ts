/** Every traveler profile on the instance, for administrators. The server refuses anyone else. */
import { pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { AdminTraveller, TravellerDeletePlan, TravellerMergePlan } from '@src/types/travellerAdmin.ts';

const route = '/api/surmai/settings/travellers';

export const listAllTravellers = async (): Promise<AdminTraveller[]> => {
  const { travellers } = await pbAdmin.send<{ travellers: AdminTraveller[] }>(route, { method: 'GET' });
  return travellers;
};

export const previewTravellerMerge = (keep: string, remove: string[]): Promise<TravellerMergePlan> =>
  pbAdmin.send(`${route}/merge/preview`, { method: 'POST', body: { keep, remove } });

export const mergeTravellers = (plan: TravellerMergePlan): Promise<TravellerMergePlan> =>
  pbAdmin.send(`${route}/merge`, {
    method: 'POST',
    body: { keep: plan.keep.id, remove: plan.remove.map((profile) => profile.id), version: plan.version },
  });

export const previewTravellerDeletion = (id: string): Promise<TravellerDeletePlan> =>
  pbAdmin.send(`${route}/${id}/deletion`, { method: 'GET' });

export const deleteTravellerAdminAction = (plan: TravellerDeletePlan): Promise<void> =>
  pbAdmin.send(`${route}/${plan.profile.id}`, { method: 'DELETE', query: { version: plan.version } });
