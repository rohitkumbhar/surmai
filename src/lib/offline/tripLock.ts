/**
 * Runs one task at a time per trip. A download that overlapped an upload could
 * otherwise store a copy fetched before the upload, and hide what it sent.
 */
const tails = new Map<string, Promise<unknown>>();

export const withTripLock = <T>(tripId: string, task: () => Promise<T>): Promise<T> => {
  const previous = tails.get(tripId) || Promise.resolve();
  const next = previous.then(task, task);
  const tail = next.catch(() => {});
  tails.set(tripId, tail);
  void tail.then(() => {
    if (tails.get(tripId) === tail) tails.delete(tripId);
  });
  return next;
};
