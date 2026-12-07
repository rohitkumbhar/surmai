/** A key-value store on IndexedDB, in memory where there is none (tests). */
const DB_NAME = 'surmai-offline';
const STORE = 'kv';

const memory = new Map<string, unknown>();
let database: Promise<IDBDatabase> | undefined;

const open = () => {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
};

const run = async <T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = operation(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
};

const persistent = () => typeof indexedDB !== 'undefined';

export const storeGet = async <T>(key: string): Promise<T | undefined> => {
  return persistent() ? ((await run('readonly', (s) => s.get(key))) as T | undefined) : (memory.get(key) as T);
};

export const storeSet = async (key: string, value: unknown) => {
  if (persistent()) {
    await run('readwrite', (s) => s.put(value, key));
  } else {
    memory.set(key, value);
  }
};

export const storeDelete = async (key: string) => {
  if (persistent()) {
    await run('readwrite', (s) => s.delete(key));
  } else {
    memory.delete(key);
  }
};

export const storeKeys = async (): Promise<string[]> => {
  return persistent() ? ((await run('readonly', (s) => s.getAllKeys())) as string[]) : [...memory.keys()];
};
