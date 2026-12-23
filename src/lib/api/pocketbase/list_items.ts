import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { newRecordId } from '@src/lib/offline/outbox.ts';
import { readTripPart } from '@src/lib/offline/readWithFallback.ts';
import { updateServerCopy } from '@src/lib/offline/savedData.ts';
import { withTripLock } from '@src/lib/offline/tripLock.ts';
import { queueCreate, queueDelete, queueUpdate, writeOrQueue } from '@src/lib/offline/writes.ts';

import type { ListKind, Trip, TripListItem } from '@src/types/trips.ts';

const COLLECTION = 'trip_list_items';
const listItems = pb.collection(COLLECTION);
const ORDER = 'position,created';

export type ListItemValues = Partial<Omit<TripListItem, 'id' | 'trip' | 'created' | 'updated'>>;

export const fetchListItems = (tripId: string): Promise<TripListItem[]> =>
  listItems.getFullList<TripListItem>({ filter: `trip="${tripId}"`, sort: ORDER });

/** Every entry of a trip's to-do, packing and idea lists, in order. */
export const listTripListItems = async (tripId: string): Promise<TripListItem[]> => {
  const items = await readTripPart(tripId, 'listItems', async () => {
    const live = await fetchListItems(tripId);
    // Ticking something reads the lists again but not the rest of the trip, so
    // the saved copy is brought up to date here rather than by saving it whole
    withTripLock(tripId, () => updateServerCopy(tripId, (saved) => ({ ...saved, listItems: live }))).catch((error) =>
      console.log('Could not save the lists for offline use', error)
    );
    return live;
  });
  return items || [];
};

// The id is chosen here, so that an entry sent again after a lost answer is not created twice
export const createListItem = (
  tripId: string,
  values: ListItemValues & { kind: ListKind; name: string },
  id = newRecordId()
): Promise<TripListItem> =>
  writeOrQueue(
    tripId,
    () => listItems.create<TripListItem>({ ...values, id, trip: tripId }),
    () => queueCreate<TripListItem>(tripId, COLLECTION, values, id)
  );

export const updateListItem = (tripId: string, itemId: string, values: ListItemValues): Promise<TripListItem> =>
  writeOrQueue(
    tripId,
    () => listItems.update<TripListItem>(itemId, values),
    () => queueUpdate<TripListItem>(tripId, COLLECTION, itemId, values)
  );

export const deleteListItem = (tripId: string, itemId: string): Promise<unknown> =>
  writeOrQueue<unknown>(
    tripId,
    () => listItems.delete(itemId),
    () => queueDelete(tripId, COLLECTION, itemId)
  );

export type PackingList = { trip: Pick<Trip, 'id' | 'name' | 'startDate'>; items: TripListItem[] };

/** The packing lists of the user's other trips, the latest trip first. */
export const listPackingLists = async (exceptTripId: string): Promise<PackingList[]> => {
  const items = await listItems.getFullList<TripListItem & { expand?: { trip?: PackingList['trip'] } }>({
    filter: `kind="packing" && trip!="${exceptTripId}"`,
    sort: ORDER,
    expand: 'trip',
    fields: 'id,trip,kind,name,quantity,traveller,position,expand.trip.id,expand.trip.name,expand.trip.startDate',
  });
  const lists = new Map<string, PackingList>();
  for (const { expand, ...item } of items) {
    if (!expand?.trip) continue;
    const list: PackingList = lists.get(item.trip) || { trip: expand.trip, items: [] };
    list.items.push(item as TripListItem);
    lists.set(item.trip, list);
  }
  return [...lists.values()].sort((a, b) => b.trip.startDate.localeCompare(a.trip.startDate));
};
