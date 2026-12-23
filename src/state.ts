import { openBackup, sealBackup } from './backup';
import { clearDayOneMark, isDayOneCategory, peekDayOneMarks } from './dayone';
import * as db from './db';
import { BUILTINS } from './model';
import { createDeviceKey, deviceKeyFromB64, isLegacyPinSettings, isOpenSettings, migrateVault } from './open-vault';
import {
  afterAccountDeleted,
  afterCategoryDeleted,
  afterCategorySaved,
  afterEntryDeleted,
  assignAuthor,
  dropEntryTombstone,
  bindSyncRefresh,
  clearTombstones,
  forgetSync,
  loadSyncSettings,
  syncNow,
  unlockSync,
  withSyncLock,
} from './sync/controller';
import { SYNC_SETTINGS_KEY } from './sync/types';
import { toast } from './toast';
import type { Account, BackupPlain, Category, Entry, Settings, StoredCategory, Value } from './types';
import { categoryToStored, decryptAccount, decryptCategory, decryptEntry, encryptCategory, encryptEntry, entryToStored, materialize } from './vault';
import { bindNotifyVault, queueNotificationRefresh, queuePartnerUpdate } from './notify-sync';

export const app = {
  booted: false,
  dbError: false,
  unlocked: false,
  key: null as CryptoKey | null,
  showSecrets: false,
  settings: null as Settings | null,
  categories: [] as Category[],
  entries: [] as Entry[],
  secretCategoryCount: 0,
  secretEntryCount: 0,
  flash: '',
  persisted: false,
};

/** One-time screen for a device that still has PIN-sealed records. */
export const migrateUi = {
  pin: '',
  error: '',
  waitUntil: 0,
  busy: false,
};

const listeners = new Set<() => void>();
let prefill: { categoryId: string; values: Record<string, Value> } | null = null;

export function subscribe(listener: () => void): void {
  listeners.add(listener);
}

export function emit(): void {
  for (const listener of listeners) listener();
}

export function setPrefill(categoryId: string, values: Record<string, Value>): void {
  prefill = { categoryId, values: { ...values } };
}

export function takePrefill(categoryId: string): Record<string, Value> | null {
  if (prefill?.categoryId !== categoryId) return null;
  const values = prefill.values;
  prefill = null;
  return values;
}

function requireKey(): CryptoKey {
  if (!app.key) throw new Error('locked');
  return app.key;
}

export async function boot(): Promise<void> {
  try {
    const settings = await db.getSettings();
    await loadSyncSettings();
    if (!settings) {
      await startFresh();
    } else if (isOpenSettings(settings)) {
      await openExisting(settings);
    } else {
      app.settings = settings;
      app.unlocked = false;
      const lockout = await db.getLockout();
      migrateUi.waitUntil = lockout.until;
    }
    app.dbError = false;
  } catch (error) {
    console.error(error);
    app.dbError = true;
  } finally {
    app.booted = true;
  }
}

const DAYONE_ENSURED_KEY = 'dayone-ensured';

/** Add 日記 once for notebooks that were created before the Day One category existed. */
async function ensureDayOneCategory(): Promise<void> {
  const stored = await db.listCategories();
  if (stored.some((row) => row.builtin === 'dayone' || row.id === 'cat_diary')) {
    await db.kvSet(DAYONE_ENSURED_KEY, true);
    return;
  }
  if (await db.kvGet<boolean>(DAYONE_ENSURED_KEY)) return;
  const seed = structuredClone(BUILTINS.find((item) => item.builtin === 'dayone'));
  if (!seed) return;
  seed.updatedAt = 0;
  await db.putCategory(categoryToStored(seed));
  await db.kvSet(DAYONE_ENSURED_KEY, true);
}

export async function reload(): Promise<void> {
  await migrateLegacyAccounts();
  await ensureDayOneCategory();
  const [storedCategories, storedEntries] = await Promise.all([db.listCategories(), db.listEntries()]);
  app.secretCategoryCount = storedCategories.filter((category) => category.secret).length;
  app.secretEntryCount = storedEntries.filter((entry) => entry.secret).length;
  const secretCategoryIds = new Set(storedCategories.filter((category) => category.secret).map((category) => category.id));
  const categories: Category[] = [];
  for (const stored of storedCategories) {
    if (stored.secret && (!app.showSecrets || !app.key)) continue;
    categories.push(await decryptCategory(stored, stored.secret ? app.key : null));
  }
  categories.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ja'));
  const known = new Set(storedCategories.map((category) => category.id));
  const entries: Entry[] = [];
  for (const stored of storedEntries) {
    if (!known.has(stored.categoryId)) continue;
    const hidden = stored.secret || secretCategoryIds.has(stored.categoryId);
    if (hidden && (!app.showSecrets || !app.key)) continue;
    entries.push(await decryptEntry(stored, stored.secret ? app.key : null));
  }
  app.categories = categories;
  app.entries = entries;
}

export function legacyAccountEntry(account: Account, categoryId = 'cat_accounts'): Entry {
  return {
    id: `legacy_acc_${account.id}`.slice(0, 80),
    categoryId,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    pinned: false,
    values: {
      service: account.service,
      ...(account.userId ? { userId: account.userId } : {}),
      ...(account.password ? { password: account.password } : {}),
      ...(account.url ? { url: account.url } : {}),
      ...(account.note ? { note: account.note } : {}),
    },
  };
}

async function migrateLegacyAccounts(): Promise<void> {
  const key = app.key;
  if (!key) return;
  const storedAccounts = await db.listAccounts();
  if (!storedAccounts.length) return;
  const storedCategory = await db.getCategory('cat_accounts');
  const category = storedCategory
    ? await decryptCategory(storedCategory, storedCategory.secret ? key : null)
    : structuredClone(BUILTINS.find((item) => item.id === 'cat_accounts')!);
  category.secret = true;
  category.sharing = 'private';
  await db.putCategory(await encryptCategory(category, key));
  const accounts: Account[] = [];
  for (const row of storedAccounts) accounts.push(await decryptAccount(row, key));
  const existingEntries = await db.listEntries();
  const existingIds = new Set(existingEntries.map((entry) => entry.id));
  const entries = accounts.map((account) => legacyAccountEntry(account)).filter((entry) => !existingIds.has(entry.id));
  const storedEntries = await Promise.all(entries.map((entry) => encryptEntry(entry, key)));
  const stored = await encryptCategory(category, key);
  await db.putCategoryAndEntries(stored, storedEntries);
  for (const account of accounts) await afterAccountDeleted(account);
  await db.clearAccounts();
}

async function seedBuiltins(settings: Settings, key: CryptoKey): Promise<void> {
  const categories: StoredCategory[] = [];
  for (const builtin of BUILTINS) {
    categories.push(builtin.secret ? await encryptCategory(structuredClone(builtin), key) : categoryToStored(structuredClone(builtin)));
  }
  await db.replaceAll(settings, categories, [], []);
}

async function persistResolvedCategorySharing(key: CryptoKey): Promise<void> {
  const stored = await db.listCategories();
  const patched: StoredCategory[] = [];
  for (const row of stored) {
    let plain: Category;
    try {
      plain = await decryptCategory(row, row.secret ? key : null);
    } catch (error) {
      console.error(error);
      continue;
    }
    if (row.sharing === plain.sharing) continue;
    patched.push({ ...row, sharing: plain.sharing });
  }
  if (patched.length) await db.putCategories(patched);
}

async function enterApp(settings: Settings, key: CryptoKey): Promise<void> {
  app.settings = settings;
  app.key = key;
  app.unlocked = true;
  app.showSecrets = false;
  migrateUi.pin = '';
  migrateUi.error = '';
  migrateUi.busy = false;
  migrateUi.waitUntil = 0;
  try {
    await persistResolvedCategorySharing(key);
  } catch (error) {
    console.error(error);
  }
  try {
    await reload();
  } catch (error) {
    console.error(error);
  }
  try {
    await resumeDayOneMark();
  } catch (error) {
    console.error(error);
  }
  await unlockSync(key);
  bindNotifyVault(key);
  queueNotificationRefresh();
  void rememberPersist();
  emit();
}

async function startFresh(): Promise<void> {
  const created = await createDeviceKey();
  const settings: Settings = {
    v: 1,
    localKeyB64: created.localKeyB64,
    idleMs: 60_000,
    hideLockMs: 0,
    seeded: true,
  };
  await seedBuiltins(settings, created.key);
  await enterApp(settings, created.key);
}

async function openExisting(settings: Settings): Promise<void> {
  if (!settings.localKeyB64) throw new Error('key');
  const key = await deviceKeyFromB64(settings.localKeyB64);
  await enterApp(settings, key);
}

function wrappedFromSync(value: unknown): { iv: string; ct: string } | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as { wrappedKeyIv?: unknown; wrappedKeyCt?: unknown };
  if (typeof row.wrappedKeyIv !== 'string' || typeof row.wrappedKeyCt !== 'string') return null;
  if (!row.wrappedKeyIv || !row.wrappedKeyCt) return null;
  return { iv: row.wrappedKeyIv, ct: row.wrappedKeyCt };
}

async function noteFailedPin(): Promise<void> {
  const lockout = await db.getLockout();
  lockout.fails += 1;
  if (lockout.fails >= 5 && lockout.fails % 5 === 0) {
    const steps = [30, 60, 120, 300];
    const index = Math.min(steps.length - 1, Math.floor(lockout.fails / 5) - 1);
    lockout.until = Date.now() + steps[index]! * 1000;
    migrateUi.waitUntil = lockout.until;
  }
  await db.setLockout(lockout);
}

export async function migrateFromPin(pin: string): Promise<'ok' | 'bad' | 'wait' | 'error'> {
  const settings = app.settings;
  if (!settings || !isLegacyPinSettings(settings)) return 'bad';
  if (migrateUi.waitUntil > Date.now()) return 'wait';
  if (!/^\d{4,8}$/.test(pin)) return 'bad';
  const [categories, entries, accounts, syncRaw] = await Promise.all([
    db.listCategories(),
    db.listEntries(),
    db.listAccounts(),
    db.kvGet<unknown>(SYNC_SETTINGS_KEY),
  ]);
  let migrated;
  try {
    migrated = await migrateVault({
      pin,
      settings,
      categories,
      entries,
      accounts,
      wrapped: wrappedFromSync(syncRaw),
    });
  } catch (error) {
    console.error(error);
    return 'error';
  }
  if (migrated === 'bad') {
    await noteFailedPin();
    return migrateUi.waitUntil > Date.now() ? 'wait' : 'bad';
  }
  const extra: Record<string, unknown> = {};
  if (migrated.touchSync && syncRaw && typeof syncRaw === 'object') {
    extra[SYNC_SETTINGS_KEY] = {
      ...(syncRaw as Record<string, unknown>),
      wrappedKeyIv: migrated.wrapped?.iv ?? null,
      wrappedKeyCt: migrated.wrapped?.ct ?? null,
    };
  }
  await withSyncLock(async () => {
    await db.replaceAll(migrated.settings, migrated.categories, migrated.entries, migrated.accounts, extra);
  });
  await enterApp(migrated.settings, migrated.key);
  return 'ok';
}

export function bindGuards(): void {
  window.setInterval(() => {
    if (app.unlocked || !migrateUi.waitUntil) return;
    const node = document.querySelector('[data-testid="pin-error"]');
    if (migrateUi.waitUntil > Date.now()) {
      if (node) node.textContent = waitText(migrateUi.waitUntil);
      return;
    }
    migrateUi.waitUntil = 0;
    migrateUi.error = '';
    emit();
  }, 500);
}

export function waitText(until: number): string {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return `すこし待ってね（${seconds}秒）`;
}

export async function setShowSecrets(on: boolean): Promise<void> {
  if (on && !app.key) return;
  app.showSecrets = on;
  app.categories = [];
  app.entries = [];
  try {
    await reload();
  } catch (error) {
    console.error(error);
    app.showSecrets = false;
    try {
      await reload();
    } catch {
      /* keep the shell usable */
    }
    toast('シークレットをひらけなかった');
  }
  emit();
}

export async function saveEntry(entry: Entry, refresh = true, options?: { dropTombstone?: boolean }): Promise<void> {
  let savedCategory: Category | undefined;
  let savedEntry: Entry | undefined;
  await withSyncLock(async () => {
    if (options?.dropTombstone) await dropEntryTombstone(entry.id);
    const storedCategory = await db.getCategory(entry.categoryId);
    if (!storedCategory) throw new Error('missing category');
    const key = app.key;
    const category = await decryptCategory(storedCategory, storedCategory.secret ? key : null);
    const existing = await db.getEntry(entry.id);
    let next = entry;
    if (existing) {
      const previous = await decryptEntry(existing, existing.secret ? key : null);
      if (!next.authorId && previous.authorId) next = { ...next, authorId: previous.authorId, authorName: previous.authorName };
    }
    next = assignAuthor(next, category);
    const stored = storedCategory.secret ? await encryptEntry(next, requireKey()) : entryToStored(next);
    await db.putEntry(stored);
    savedCategory = category;
    savedEntry = next;
  });
  void syncNow();
  queueNotificationRefresh();
  if (savedCategory && savedEntry) queuePartnerUpdate(savedCategory, savedEntry);
  if (refresh) {
    await reload();
    emit();
  } else {
    await reload();
  }
}

export async function deleteEntry(id: string, sync = true): Promise<void> {
  await withSyncLock(async () => {
    const stored = await db.getEntry(id);
    const storedCategory = stored ? await db.getCategory(stored.categoryId) : undefined;
    const key = app.key;
    let plain: Entry | undefined;
    let category: Category | undefined;
    if (stored && storedCategory) {
      category = await decryptCategory(storedCategory, storedCategory.secret ? key : null);
      plain = await decryptEntry(stored, stored.secret ? key : null);
    }
    await db.deleteEntry(id);
    if (plain && category) await afterEntryDeleted(plain, category);
  });
  if (sync) void syncNow();
  queueNotificationRefresh();
  await reload();
  emit();
}

/** Put a deleted row back. A newer updatedAt wins over a tombstone that already synced. */
export async function restoreDeletedEntry(entry: Entry): Promise<void> {
  const restored: Entry = { ...entry, updatedAt: Date.now(), values: { ...entry.values } };
  await saveEntry(restored, true, { dropTombstone: true });
}

/** Non-secret categories still marked private. They stay on this phone until someone taps 共有する. */
export function privateLocalCategories(categories: Category[] = app.categories): Category[] {
  return categories.filter((category) => !category.secret && category.sharing === 'private');
}

export async function saveCategory(category: Category): Promise<void> {
  await withSyncLock(async () => {
    const previousStored = await db.getCategory(category.id);
    const key = requireKey();
    const previous = previousStored ? await decryptCategory(previousStored, previousStored.secret ? key : null) : null;
    const next: Category = { ...category, updatedAt: Date.now() };
    const stored = next.secret ? await encryptCategory(next, key) : categoryToStored(next);
    if (previousStored && previousStored.secret !== next.secret) {
      const existing = await db.entriesByCategory(next.id);
      const nextEntries = [];
      for (const storedEntry of existing) {
        const plain = await decryptEntry(storedEntry, storedEntry.secret ? key : null);
        nextEntries.push(next.secret ? await encryptEntry(plain, key) : entryToStored(plain));
      }
      await db.putCategoryAndEntries(stored, nextEntries);
    } else {
      await db.putCategory(stored);
    }
    await afterCategorySaved(next, previous);
  });
  void syncNow();
  queueNotificationRefresh();
  await reload();
  emit();
}

export async function deleteCategory(id: string): Promise<void> {
  await withSyncLock(async () => {
    const stored = await db.getCategory(id);
    const key = requireKey();
    const plain = stored ? await decryptCategory(stored, stored.secret ? key : null) : undefined;
    const storedEntries = await db.entriesByCategory(id);
    await db.deleteCategoryCascade(id);
    if (plain) await afterCategoryDeleted(plain, storedEntries.map((entry) => entry.id));
  });
  void syncNow();
  queueNotificationRefresh();
  await reload();
  emit();
}

export async function moveCategory(id: string, direction: -1 | 1): Promise<void> {
  const visibleIds = app.categories.map((category) => category.id);
  const index = visibleIds.indexOf(id);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= visibleIds.length) return;
  await reorderCategoryToIndex(id, targetIndex);
}

export async function reorderCategory(id: string, targetId: string): Promise<void> {
  const visibleIds = app.categories.map((category) => category.id);
  const targetIndex = visibleIds.indexOf(targetId);
  if (targetIndex < 0 || !visibleIds.includes(id)) return;
  await reorderCategoryToIndex(id, targetIndex);
}

async function reorderCategoryToIndex(id: string, targetIndex: number): Promise<void> {
  await withSyncLock(async () => {
    const all = (await db.listCategories()).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
    const visible = new Set(app.categories.map((category) => category.id));
    const visibleIds = all.map((category) => category.id).filter((categoryId) => visible.has(categoryId));
    const index = visibleIds.indexOf(id);
    if (index < 0 || targetIndex < 0 || targetIndex >= visibleIds.length || index === targetIndex) return;
    const [moved] = visibleIds.splice(index, 1);
    if (!moved) return;
    visibleIds.splice(targetIndex, 0, moved);
    let cursor = 0;
    const order = all.map((category) => (visible.has(category.id) ? visibleIds[cursor++]! : category.id));
    const byId = new Map(all.map((category) => [category.id, category]));
    const now = Date.now();
    const rewritten = order.map((categoryId, position) => {
      const category = byId.get(categoryId)!;
      const sort = (position + 1) * 10;
      if (category.sort !== sort && category.sharing !== 'private') category.updatedAt = now;
      category.sort = sort;
      return category;
    });
    await db.putCategories(rewritten);
  });
  void syncNow();
  queueNotificationRefresh();
  await reload();
  emit();
}

export async function buildBackup(): Promise<BackupPlain> {
  const key = requireKey();
  const [storedCategories, storedEntries] = await Promise.all([db.listCategories(), db.listEntries()]);
  const categories: Category[] = [];
  for (const stored of storedCategories) categories.push(await decryptCategory(stored, stored.secret ? key : null));
  const entries: Entry[] = [];
  for (const stored of storedEntries) entries.push(await decryptEntry(stored, stored.secret ? key : null));
  return {
    magic: 'hibi-note',
    v: 1,
    exportedAt: Date.now(),
    prefs: {
      idleMs: app.settings?.idleMs ?? 60_000,
      hideLockMs: app.settings?.hideLockMs ?? 0,
    },
    categories,
    entries,
  };
}

export async function exportBackup(passphrase: string): Promise<string> {
  if (passphrase.length < 8) throw new Error('short');
  const data = await buildBackup();
  return sealBackup(data, passphrase);
}

export async function readBackup(serialized: string, passphrase: string): Promise<BackupPlain> {
  if (passphrase.length < 8) throw new Error('short');
  return openBackup(serialized, passphrase);
}

export async function commitImport(data: BackupPlain): Promise<void> {
  const settings = app.settings;
  const key = requireKey();
  if (!settings) throw new Error('setup');
  await withSyncLock(async () => {
    settings.idleMs = data.prefs.idleMs;
    settings.hideLockMs = data.prefs.hideLockMs;
    settings.seeded = true;
    const categories = [...data.categories];
    const entries = [...data.entries];
    if (!categories.some((category) => category.builtin === 'dayone' || category.id === 'cat_diary')) {
      const seed = structuredClone(BUILTINS.find((item) => item.builtin === 'dayone'));
      if (seed) {
        seed.updatedAt = 0;
        categories.push(seed);
      }
    }
    if (data.accounts?.length) {
      let accountCategory = categories.find((category) => category.id === 'cat_accounts');
      if (!accountCategory) {
        accountCategory = structuredClone(BUILTINS.find((item) => item.id === 'cat_accounts')!);
        categories.push(accountCategory);
      }
      accountCategory.secret = true;
      accountCategory.sharing = 'private';
      const knownIds = new Set(entries.map((entry) => entry.id));
      for (const account of data.accounts) {
        const entry = legacyAccountEntry(account, accountCategory.id);
        if (!knownIds.has(entry.id)) {
          entries.push(entry);
          knownIds.add(entry.id);
        }
      }
    }
    const stored = await materialize(categories, entries, key);
    await db.replaceAll(settings, stored.categories, stored.entries, []);
    await clearTombstones();
    app.settings = settings;
    app.showSecrets = false;
  });
  void syncNow();
  queueNotificationRefresh();
  await reload();
  emit();
}

export async function wipeAll(): Promise<void> {
  await withSyncLock(async () => {
    await forgetSync();
    bindNotifyVault(null);
    await db.deleteDatabase();
  });
  app.settings = null;
  app.key = null;
  app.unlocked = false;
  app.showSecrets = false;
  app.categories = [];
  app.entries = [];
  app.secretCategoryCount = 0;
  app.secretEntryCount = 0;
  prefill = null;
  migrateUi.pin = '';
  migrateUi.error = '';
  migrateUi.busy = false;
  migrateUi.waitUntil = 0;
  try {
    await startFresh();
  } catch (error) {
    console.error(error);
    app.dbError = true;
    emit();
    throw error;
  }
}

bindSyncRefresh(async () => {
  if (!app.unlocked) return;
  await reload();
  emit();
});

let applyingDayOneMark = false;

/** Finish Day One links that were interrupted when the shortcut took the screen. */
export async function resumeDayOneMark(): Promise<void> {
  if (!app.unlocked || applyingDayOneMark) return;
  const pending = peekDayOneMarks();
  if (!pending.length) return;
  applyingDayOneMark = true;
  try {
    for (const entry of pending) {
      const category = app.categories.find((item) => item.id === entry.categoryId);
      if (!category || !isDayOneCategory(category)) {
        clearDayOneMark(entry.id);
        continue;
      }
      try {
        await saveEntry({ ...entry, dayOneLinked: true, values: { ...entry.values } });
        clearDayOneMark(entry.id);
      } catch (error) {
        console.error(error);
      }
    }
  } finally {
    applyingDayOneMark = false;
  }
}

async function rememberPersist(): Promise<void> {
  try {
    if (!navigator.storage?.persist) return;
    app.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    const node = document.querySelector('[data-persist]');
    if (node) node.textContent = app.persisted ? 'この端末に残す許可があるよ' : 'ホーム画面に追加すると消えにくいよ';
  } catch {
    /* persistence is optional */
  }
}
