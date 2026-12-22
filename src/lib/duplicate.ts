/**
 * A copy of an entry to start a new one from: everything but its identity, its
 * expense and its files, which stay with the original.
 */
export const duplicateOf = <T extends object>(entry: T): T =>
  ({ ...entry, id: undefined, expenseId: undefined, attachmentReferences: [] }) as unknown as T;
