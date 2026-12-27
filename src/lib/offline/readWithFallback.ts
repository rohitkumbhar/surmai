import { ClientResponseError } from 'pocketbase';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { isReachable, setReachable } from '@src/lib/offline/connectivity.ts';
import { hasPendingChanges } from '@src/lib/offline/outbox.ts';
import { getSavedTrip } from '@src/lib/offline/savedData.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { Trip } from '@src/types/trips.ts';

/** The server cannot be reached and this device has no copy of the data. */
export class NotSavedError extends Error {
  constructor() {
    super('Not saved on this device');
    this.name = 'NotSavedError';
  }
}

class SlowServerError extends Error {}

/** How long to wait for the server before showing a saved copy instead. */
const SLOW_MS = 8000;

export const isUnreachableError = (error: unknown) => {
  if (error instanceof SlowServerError) return true;
  // Status 0 is a request without a response, the others come from a reverse
  // proxy in front of a server that is down
  return error instanceof ClientResponseError && !error.isAbort && [0, 502, 503, 504].includes(error.status);
};

const withTimeout = <T>(request: Promise<T>) => {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SlowServerError()), SLOW_MS);
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
};

/**
 * Asks the server, and falls back to the saved copy when it cannot answer.
 * Data of a trip with changes not yet sent is read from the saved copy, which
 * shows them.
 */
export const readWithFallback = async <T>(
  live: () => Promise<T>,
  saved: () => Promise<T | undefined>,
  tripId?: string
): Promise<T> => {
  const copy = await saved().catch(() => undefined);

  // With an expired session the server answers with empty lists, not an error
  if (copy !== undefined && (!isReachable() || !pb.authStore.isValid)) {
    return copy;
  }
  if (copy !== undefined && tripId && (await hasPendingChanges(tripId))) {
    return copy;
  }

  try {
    const result = await (copy === undefined ? live() : withTimeout(live()));
    setReachable(true);
    return result;
  } catch (error) {
    if (!isUnreachableError(error)) throw error;
    setReachable(false);
    if (copy !== undefined) return copy;
    throw new NotSavedError();
  }
};

type TripPart =
  | 'transportations'
  | 'lodgings'
  | 'activities'
  | 'expenses'
  | 'expenseSummary'
  | 'attachments'
  | 'collaborators'
  | 'listItems'
  | 'journal';

export const readTripPart = <K extends TripPart>(tripId: string, part: K, live: () => Promise<SavedTrip[K]>) => {
  return readWithFallback<SavedTrip[K]>(live, async () => (await getSavedTrip(tripId))?.[part], tripId);
};

/** For a trip list read from this device, whose actions all need the server. */
export const asReadOnly = (trip: Trip): Trip => ({ ...trip, canUpdate: false });
