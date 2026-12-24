// A small promise wrapper around IndexedDB, the browser's built-in database.
// It keeps BrewHive free of runtime dependencies. If the app later moves to a
// library such as Dexie, only this file and store.ts need to change.

const DB_NAME = 'brewhive';
// 2: adds the ingredient library (v0.2). 3: adds equipment (v0.3). 7: reminders. 8: photos. 9: photos'
// bytes, in a store of their own. 10: sync, the account and each record as it last synced. Opening creates any store that's missing.
const DB_VERSION = 10;

export const STORES = ['recipes', 'batches', 'events', 'cellar', 'pours', 'ingredients', 'equipment', 'stock',
  'shopping',
  'packaging', 'reminders', 'photos', 'photoFiles', 'settings', 'sync', 'synced'] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

/** How long storage gets to answer before BrewHive says so, instead of waiting on a blank screen. */
export const STORAGE_WAIT_MS = 10_000;

/** The promise, or an error once STORAGE_WAIT_MS pass without an answer. */
export function withTimeout<T>(promise: Promise<T>, what: string, ms = STORAGE_WAIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`This browser's storage didn't answer while ${what} (waited ${Math.round(ms / 1000)} seconds).`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Deletes BrewHive's whole database, for starting a preview over. Resolves once it's gone (or the browser gives up). */
export function deleteDatabase(): Promise<void> {
  return new Promise((resolve) => {
    void dbPromise?.then((db) => db.close()).catch(() => {});
    dbPromise = null;
    // Don't wait on stuck storage for ever: reloading is worth trying either way.
    setTimeout(resolve, 3000);
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab opened a newer version: let it upgrade.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('BrewHive is open in another tab that is blocking an update.'));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

/**
 * Resolves once everything asked of the transaction is saved. Nothing can be added to it after this: it
 * tells the browser so, which then finishes the save without the page. Otherwise a page that a phone
 * pauses right then keeps the stores locked, and no other BrewHive page can open.
 */
function finish(tx: IDBTransaction): Promise<void> {
  const finished = done(tx);
  tx.commit?.();
  return finished;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('The database transaction was aborted.'));
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return result(db.transaction(store, 'readonly').objectStore(store).getAll() as IDBRequest<T[]>);
}

export async function getOne<T>(store: StoreName, id: string): Promise<T | undefined> {
  const db = await openDb();
  return result(db.transaction(store, 'readonly').objectStore(store).get(id) as IDBRequest<T | undefined>);
}

/** The ids in a store, without reading what's kept under them. */
export async function getIds(store: StoreName): Promise<string[]> {
  const db = await openDb();
  return (await result(db.transaction(store, 'readonly').objectStore(store).getAllKeys())) as string[];
}

export async function putMany<T>(store: StoreName, records: T[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const record of records) os.put(record);
  await finish(tx);
  notify();
}

/** Writes to several stores at once: all of it is saved, or none of it (if space runs out, say). */
export async function writeTogether(writes: { store: StoreName; put?: unknown[]; remove?: string[] }[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    writes.map((w) => w.store),
    'readwrite',
  );
  for (const w of writes) {
    const os = tx.objectStore(w.store);
    for (const record of w.put ?? []) os.put(record);
    for (const id of w.remove ?? []) os.delete(id);
  }
  await finish(tx);
  notify();
}

/** Several stores as they are at one moment. */
export async function readTogether(stores: StoreName[]): Promise<Map<StoreName, unknown[]>> {
  const db = await openDb();
  const tx = db.transaction(stores, 'readonly');
  const lists = await Promise.all(stores.map((s) => result(tx.objectStore(s).getAll() as IDBRequest<unknown[]>)));
  return new Map(stores.map((s, i) => [s, lists[i]]));
}

/**
 * Reads some records and saves others with nothing able to come between: `decide` gets the records asked
 * for (undefined when one isn't there), and gives what to save, or null for nothing. Whether it saved.
 * `also` are stores it can save to that nothing is read from. With `quiet`, screens aren't told: for many
 * saves in a row, call notify after the last, or they read everything again after each.
 */
export async function changeTogether(read: { store: StoreName; id: string }[], also: StoreName[], decide: (found: unknown[]) => { store: StoreName; put?: unknown[]; remove?: string[] }[] | null, quiet = false): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction([...new Set([...read.map((r) => r.store), ...also])], 'readwrite');
  const found = await Promise.all(read.map((r) => result(tx.objectStore(r.store).get(r.id) as IDBRequest<unknown>)));
  const writes = decide(found);
  for (const w of writes ?? []) {
    for (const record of w.put ?? []) tx.objectStore(w.store).put(record);
    for (const id of w.remove ?? []) tx.objectStore(w.store).delete(id);
  }
  await finish(tx);
  if (writes && !quiet) notify();
  return writes !== null;
}

export async function clearAll(): Promise<void> {
  const db = await withTimeout(openDb(), 'opening the database');
  const tx = db.transaction([...STORES], 'readwrite');
  for (const name of STORES) tx.objectStore(name).clear();
  await withTimeout(finish(tx), 'erasing');
  notify();
}

// --- Change notifications ---------------------------------------------------
// Screens subscribe so they re-read after any write, including writes made in
// another tab of the same browser.

type Listener = () => void;
const listeners = new Set<Listener>();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('brewhive-db') : null;

if (channel) {
  channel.onmessage = () => {
    for (const listener of listeners) listener();
  };
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notify(): void {
  for (const listener of listeners) listener();
  channel?.postMessage('changed');
}
