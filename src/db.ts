import { isLegacyPinSettings, isOpenSettings } from './open-vault';
import { SYNC_SETTINGS_KEY, SYNC_TOMBSTONES_KEY } from './sync/types';
import type { Lockout, Settings, StoredAccount, StoredCategory, StoredEntry } from './types';

const DB_NAME = 'hibi-note';
const DB_VERSION = 2;

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('categories')) db.createObjectStore('categories', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('entries')) {
        const store = db.createObjectStore('entries', { keyPath: 'id' });
        store.createIndex('byCategory', 'categoryId');
      }
      if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
  });
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const request = tx.objectStore('kv').get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(value, key);
  await transactionDone(tx);
}

export async function getSettings(): Promise<Settings | null> {
  const settings = await kvGet<Settings>('settings');
  if (!settings) return null;
  if (settings.v !== 1) throw new Error('settings');
  if (isOpenSettings(settings) || isLegacyPinSettings(settings)) return settings;
  throw new Error('settings');
}

export async function getLockout(): Promise<Lockout> {
  return (await kvGet<Lockout>('lockout')) ?? { fails: 0, until: 0 };
}

export async function setLockout(lockout: Lockout): Promise<void> {
  await kvSet('lockout', lockout);
}

async function getAll<T>(name: 'categories' | 'entries' | 'accounts'): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, 'readonly');
    const request = tx.objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

export function listCategories(): Promise<StoredCategory[]> {
  return getAll<StoredCategory>('categories');
}

export function listEntries(): Promise<StoredEntry[]> {
  return getAll<StoredEntry>('entries');
}

export function listAccounts(): Promise<StoredAccount[]> {
  return getAll<StoredAccount>('accounts');
}

export async function getCategory(id: string): Promise<StoredCategory | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('categories', 'readonly');
    const request = tx.objectStore('categories').get(id);
    request.onsuccess = () => resolve(request.result as StoredCategory | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function getEntry(id: string): Promise<StoredEntry | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readonly');
    const request = tx.objectStore('entries').get(id);
    request.onsuccess = () => resolve(request.result as StoredEntry | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function entriesByCategory(categoryId: string): Promise<StoredEntry[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readonly');
    const request = tx.objectStore('entries').index('byCategory').getAll(categoryId);
    request.onsuccess = () => resolve(request.result as StoredEntry[]);
    request.onerror = () => reject(request.error);
  });
}

export async function putCategory(category: StoredCategory): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('categories', 'readwrite');
  tx.objectStore('categories').put(category);
  await transactionDone(tx);
}

export async function putCategories(categories: StoredCategory[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('categories', 'readwrite');
  for (const category of categories) tx.objectStore('categories').put(category);
  await transactionDone(tx);
}

export async function putEntry(entry: StoredEntry): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('entries', 'readwrite');
  tx.objectStore('entries').put(entry);
  await transactionDone(tx);
}

export async function putCategoryAndEntries(category: StoredCategory, entries: StoredEntry[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['categories', 'entries'], 'readwrite');
  tx.objectStore('categories').put(category);
  const store = tx.objectStore('entries');
  for (const entry of entries) store.put(entry);
  await transactionDone(tx);
}

export async function putAccount(account: StoredAccount): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('accounts', 'readwrite');
  tx.objectStore('accounts').put(account);
  await transactionDone(tx);
}

export async function deleteAccount(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('accounts', 'readwrite');
  tx.objectStore('accounts').delete(id);
  await transactionDone(tx);
}

export async function clearAccounts(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('accounts', 'readwrite');
  tx.objectStore('accounts').clear();
  await transactionDone(tx);
}

export async function deleteEntry(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('entries', 'readwrite');
  tx.objectStore('entries').delete(id);
  await transactionDone(tx);
}

export async function deleteCategoryCascade(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['categories', 'entries'], 'readwrite');
  tx.objectStore('categories').delete(id);
  const request = tx.objectStore('entries').index('byCategory').openCursor(IDBKeyRange.only(id));
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    cursor.delete();
    cursor.continue();
  };
  await transactionDone(tx);
}

export async function replaceAll(
  settings: Settings,
  categories: StoredCategory[],
  entries: StoredEntry[],
  accounts: StoredAccount[],
  extra: Record<string, unknown> = {},
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['kv', 'categories', 'entries', 'accounts'], 'readwrite');
  tx.objectStore('kv').put(settings, 'settings');
  tx.objectStore('kv').put({ fails: 0, until: 0 }, 'lockout');
  const categoryStore = tx.objectStore('categories');
  const entryStore = tx.objectStore('entries');
  const accountStore = tx.objectStore('accounts');
  categoryStore.clear();
  entryStore.clear();
  accountStore.clear();
  for (const category of categories) categoryStore.put(category);
  for (const entry of entries) entryStore.put(entry);
  for (const account of accounts) accountStore.put(account);
  for (const [key, value] of Object.entries(extra)) tx.objectStore('kv').put(value, key);
  await transactionDone(tx);
}

export async function applySyncBatch(batch: {
  deleteEntryIds: string[];
  deleteCategoryIds: string[];
  deleteAccountIds?: string[];
  putCategories: StoredCategory[];
  putEntries: StoredEntry[];
  putAccounts?: StoredAccount[];
  tombstones: unknown;
  syncSettings?: unknown;
}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['kv', 'categories', 'entries', 'accounts'], 'readwrite');
  const entries = tx.objectStore('entries');
  const categories = tx.objectStore('categories');
  const accounts = tx.objectStore('accounts');
  for (const id of batch.deleteEntryIds) entries.delete(id);
  for (const id of batch.deleteCategoryIds) {
    categories.delete(id);
    const request = entries.index('byCategory').openCursor(IDBKeyRange.only(id));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
  }
  for (const id of batch.deleteAccountIds ?? []) accounts.delete(id);
  for (const category of batch.putCategories) categories.put(category);
  for (const entry of batch.putEntries) entries.put(entry);
  for (const account of batch.putAccounts ?? []) accounts.put(account);
  tx.objectStore('kv').put(batch.tombstones, SYNC_TOMBSTONES_KEY);
  if (batch.syncSettings !== undefined) tx.objectStore('kv').put(batch.syncSettings, SYNC_SETTINGS_KEY);
  await transactionDone(tx);
}

export async function deleteDatabase(): Promise<void> {
  if (opening) {
    const db = await opening.catch(() => null);
    db?.close();
  }
  opening = null;
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}
