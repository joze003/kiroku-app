import { openBackup, sealBackup } from './backup';
import { KDF_ITERATIONS, b64ToBytes, bufToB64, pinMaterial, timingSafeEqual } from './crypto';
import * as db from './db';
import { uid } from './html';
import { BUILTINS, nowLocalDatetime, templateKey, templateLabel, todayISO } from './model';
import {
  afterAccountDeleted,
  afterAccountSaved,
  afterCategoryDeleted,
  afterCategorySaved,
  afterEntryDeleted,
  assignAuthor,
  bindSyncRefresh,
  clearTombstones,
  forgetSync,
  loadSyncSettings,
  pauseSync,
  rewrapForNewPin,
  syncNow,
  unlockSync,
  withSyncLock,
} from './sync/controller';
import { toast } from './toast';
import type { Account, BackupPlain, Category, Entry, Settings, StoredCategory, Value } from './types';
import { categoryToStored, decryptAccount, decryptCategory, decryptEntry, encryptAccount, encryptCategory, encryptEntry, entryToStored, materialize, sealAccounts } from './vault';

export type LockMode = 'create' | 'confirm' | 'unlock' | 'restore' | 'restore-pin' | 'restore-confirm';

export const app = {
  booted: false,
  dbError: false,
  unlocked: false,
  key: null as CryptoKey | null,
  showSecrets: false,
  settings: null as Settings | null,
  categories: [] as Category[],
  entries: [] as Entry[],
  accounts: [] as Account[],
  secretCategoryCount: 0,
  secretEntryCount: 0,
  pauseLock: false,
  flash: '',
  persisted: false,
};

export const lockUi = {
  mode: 'create' as LockMode,
  pin: '',
  firstPin: '',
  error: '',
  waitUntil: 0,
  busy: false,
};

const listeners = new Set<() => void>();
const revealedAccountIds = new Set<string>();
let pendingBackup: BackupPlain | null = null;
let prefill: { categoryId: string; values: Record<string, Value> } | null = null;
let idleTimer = 0;
let hideTimer = 0;

export function subscribe(listener: () => void): void {
  listeners.add(listener);
}

export function emit(): void {
  for (const listener of listeners) listener();
}

export function holdBackup(data: BackupPlain | null): void {
  pendingBackup = data;
}

export function isAccountRevealed(id: string): boolean {
  return revealedAccountIds.has(id);
}

export function setAccountRevealed(id: string, revealed: boolean): void {
  if (revealed) revealedAccountIds.add(id);
  else revealedAccountIds.delete(id);
}

export function concealAccounts(): void {
  revealedAccountIds.clear();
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
    app.settings = await db.getSettings();
    await loadSyncSettings();
    const lockout = await db.getLockout();
    lockUi.waitUntil = lockout.until;
    lockUi.mode = app.settings ? 'unlock' : 'create';
    app.dbError = false;
  } catch (error) {
    console.error(error);
    app.dbError = true;
  } finally {
    app.booted = true;
  }
}

export async function reload(): Promise<void> {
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
  const accounts: Account[] = [];
  if (app.key) {
    for (const stored of await db.listAccounts()) {
      try {
        accounts.push(await decryptAccount(stored, app.key));
      } catch (error) {
        console.error(error);
      }
    }
    accounts.sort((a, b) => a.service.localeCompare(b.service, 'ja') || a.createdAt - b.createdAt);
  }
  app.categories = categories;
  app.entries = entries;
  app.accounts = accounts;
}

async function seedAndStore(settings: Settings, key: CryptoKey, backup: BackupPlain | null): Promise<void> {
  if (backup) {
    settings.idleMs = backup.prefs.idleMs;
    settings.hideLockMs = backup.prefs.hideLockMs;
    const stored = await materialize(backup.categories, backup.entries, key);
    const accounts = backup.accounts !== undefined ? await sealAccounts(backup.accounts, key) : [];
    await db.replaceAll(settings, stored.categories, stored.entries, accounts);
    return;
  }
  const categories: StoredCategory[] = [];
  for (const builtin of BUILTINS) {
    categories.push(builtin.secret ? await encryptCategory(structuredClone(builtin), key) : categoryToStored(structuredClone(builtin)));
  }
  await db.replaceAll(settings, categories, [], []);
}

export async function setup(pin: string, expectBackup = false): Promise<void> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('pin');
  const backup = pendingBackup;
  pendingBackup = null;
  if (expectBackup && !backup) {
    lockUi.busy = false;
    lockUi.mode = app.settings ? 'unlock' : 'create';
    lockUi.error = 'バックアップの読み込みが切れたよ。もう一度ためしてね';
    emit();
    return;
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { key, verifierB64 } = await pinMaterial(pin, salt, KDF_ITERATIONS);
  const settings: Settings = {
    v: 1,
    saltB64: bufToB64(salt),
    verifierB64,
    iterations: KDF_ITERATIONS,
    idleMs: 60_000,
    hideLockMs: 0,
    seeded: true,
  };
  await seedAndStore(settings, key, backup);
  app.settings = settings;
  app.key = key;
  app.unlocked = true;
  app.showSecrets = false;
  lockUi.pin = '';
  lockUi.firstPin = '';
  lockUi.error = '';
  lockUi.mode = 'unlock';
  try {
    await reload();
  } catch (error) {
    console.error(error);
  }
  await unlockSync(key);
  resetIdle();
  void rememberPersist();
  emit();
}

export async function unlock(pin: string): Promise<'ok' | 'bad' | 'wait'> {
  if (!/^\d{4,8}$/.test(pin)) return 'bad';
  const settings = app.settings;
  if (!settings) return 'bad';
  if (lockUi.waitUntil > Date.now()) return 'wait';
  const salt = b64ToBytes(settings.saltB64);
  const { key, verifierB64 } = await pinMaterial(pin, salt, settings.iterations);
  const stored = b64ToBytes(settings.verifierB64);
  const got = b64ToBytes(verifierB64);
  if (!timingSafeEqual(stored, got)) {
    const lockout = await db.getLockout();
    lockout.fails += 1;
    if (lockout.fails >= 5 && lockout.fails % 5 === 0) {
      const steps = [30, 60, 120, 300];
      const index = Math.min(steps.length - 1, Math.floor(lockout.fails / 5) - 1);
      lockout.until = Date.now() + steps[index]! * 1000;
      lockUi.waitUntil = lockout.until;
    }
    await db.setLockout(lockout);
    return 'bad';
  }
  await db.setLockout({ fails: 0, until: 0 });
  lockUi.waitUntil = 0;
  app.key = key;
  app.unlocked = true;
  app.showSecrets = false;
  lockUi.pin = '';
  lockUi.error = '';
  await reload();
  await unlockSync(key);
  resetIdle();
  void rememberPersist();
  emit();
  return 'ok';
}

export function lock(): void {
  pauseSync();
  window.clearTimeout(idleTimer);
  window.clearTimeout(hideTimer);
  app.unlocked = false;
  app.key = null;
  app.showSecrets = false;
  app.categories = [];
  app.entries = [];
  app.accounts = [];
  concealAccounts();
  pendingBackup = null;
  prefill = null;
  lockUi.mode = app.settings ? 'unlock' : 'create';
  lockUi.pin = '';
  lockUi.firstPin = '';
  lockUi.busy = false;
  if (!lockUi.error) lockUi.error = '';
  emit();
}

export function resetIdle(): void {
  window.clearTimeout(idleTimer);
  if (!app.unlocked || !app.settings) return;
  const wait = app.settings.idleMs;
  idleTimer = window.setTimeout(() => {
    if (app.pauseLock) resetIdle();
    else lock();
  }, wait);
}

export function bindGuards(): void {
  const bump = () => {
    if (app.unlocked) resetIdle();
  };
  window.addEventListener('pointerdown', bump, { passive: true });
  window.addEventListener('keydown', bump, { passive: true });
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('input[type="file"], label.file-btn')) app.pauseLock = true;
    },
    true,
  );
  window.addEventListener('focus', () => {
    window.setTimeout(() => {
      app.pauseLock = false;
    }, 400);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') {
      window.clearTimeout(hideTimer);
      if (app.unlocked) resetIdle();
      return;
    }
    if (!app.unlocked) {
      lockUi.pin = '';
      lockUi.firstPin = '';
      lockUi.busy = false;
      pendingBackup = null;
      if (lockUi.mode === 'confirm') lockUi.mode = 'create';
      if (lockUi.mode === 'restore' || lockUi.mode === 'restore-pin' || lockUi.mode === 'restore-confirm') {
        lockUi.mode = app.settings ? 'unlock' : 'create';
        lockUi.error = 'バックアップは最初からやりなおしてね';
      }
      emit();
      return;
    }
    if (app.pauseLock) return;
    const wait = app.settings?.hideLockMs ?? 0;
    window.clearTimeout(hideTimer);
    if (wait <= 0) lock();
    else {
      hideTimer = window.setTimeout(() => {
        if (document.visibilityState === 'hidden' && !app.pauseLock) lock();
      }, wait);
    }
  });
  window.setInterval(() => {
    if (app.unlocked || !lockUi.waitUntil) return;
    const node = document.querySelector('[data-testid="pin-error"]');
    if (lockUi.waitUntil > Date.now()) {
      if (node) node.textContent = waitText(lockUi.waitUntil);
      return;
    }
    lockUi.waitUntil = 0;
    lockUi.error = '';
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

export async function saveEntry(entry: Entry, refresh = true): Promise<void> {
  await withSyncLock(async () => {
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
  });
  void syncNow();
  if (refresh) {
    await reload();
    emit();
  } else {
    await reload();
  }
}

export async function deleteEntry(id: string): Promise<void> {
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
  void syncNow();
  await reload();
  emit();
}

export async function togglePin(id: string): Promise<void> {
  const current = app.entries.find((entry) => entry.id === id);
  if (!current) return;
  const next: Entry = { ...current, pinned: !current.pinned, updatedAt: Date.now(), values: { ...current.values } };
  await saveEntry(next);
}

export async function quickAdd(categoryId: string): Promise<'form' | Entry> {
  const category = app.categories.find((item) => item.id === categoryId);
  if (!category) throw new Error('missing category');
  const quick = category.fields.find((field) => field.quick && field.type === 'number');
  if (!quick) return 'form';
  const recent = [...app.entries]
    .filter((entry) => entry.categoryId === categoryId)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const missingRequired = category.fields.some((field) => field.required && field.type === 'text' && !recent?.values[field.id]);
  if (!recent || missingRequired) {
    const values: Record<string, Value> = { [quick.id]: 1 };
    for (const field of category.fields) {
      if (field.type === 'date') values[field.id] = field.withTime ? nowLocalDatetime() : todayISO();
    }
    setPrefill(categoryId, values);
    return 'form';
  }
  return createFromTemplate(recent);
}

export async function createFromTemplate(source: Entry): Promise<Entry> {
  const category = app.categories.find((item) => item.id === source.categoryId);
  if (!category) throw new Error('missing category');
  const values: Record<string, Value> = { ...source.values };
  for (const field of category.fields) {
    if (field.id === 'memo' || field.label === 'メモ') delete values[field.id];
    if (field.quick && field.type === 'number') values[field.id] = 1;
    if (field.type === 'date') values[field.id] = field.withTime ? nowLocalDatetime() : todayISO();
  }
  const now = Date.now();
  const entry: Entry = {
    id: uid(),
    categoryId: category.id,
    createdAt: now,
    updatedAt: now,
    pinned: false,
    values,
  };
  await saveEntry(entry);
  return entry;
}

export function recentTemplates(limit = 8): { entry: Entry; category: Category; label: string }[] {
  const seen = new Set<string>();
  const result: { entry: Entry; category: Category; label: string }[] = [];
  const ordered = [...app.entries].sort((a, b) => b.createdAt - a.createdAt);
  for (const entry of ordered) {
    const category = app.categories.find((item) => item.id === entry.categoryId);
    if (!category) continue;
    const key = `${category.id}|${templateKey(entry, category)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ entry, category, label: templateLabel(entry, category) });
    if (result.length >= limit) break;
  }
  return result;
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
  await reload();
  emit();
}

export async function moveCategory(id: string, direction: -1 | 1): Promise<void> {
  await withSyncLock(async () => {
    const all = (await db.listCategories()).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
    const visible = new Set(app.categories.map((category) => category.id));
    const visibleIds = all.map((category) => category.id).filter((categoryId) => visible.has(categoryId));
    const index = visibleIds.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= visibleIds.length) return;
    const swap = visibleIds[index]!;
    visibleIds[index] = visibleIds[target]!;
    visibleIds[target] = swap;
    let cursor = 0;
    const order = all.map((category) => (visible.has(category.id) ? visibleIds[cursor++]! : category.id));
    const byId = new Map(all.map((category) => [category.id, category]));
    const now = Date.now();
    const rewritten = order.map((categoryId, position) => {
      const category = byId.get(categoryId)!;
      const sort = (position + 1) * 10;
      if (category.sort !== sort && category.sharing === 'shared') category.updatedAt = now;
      category.sort = sort;
      return category;
    });
    await db.putCategories(rewritten);
  });
  void syncNow();
  await reload();
  emit();
}

async function plainAccounts(key: CryptoKey): Promise<Account[]> {
  const stored = await db.listAccounts();
  const accounts: Account[] = [];
  for (const row of stored) accounts.push(await decryptAccount(row, key));
  return accounts;
}

export async function saveAccount(account: Account): Promise<void> {
  await withSyncLock(async () => {
    const key = requireKey();
    const existing = (await db.listAccounts()).find((row) => row.id === account.id);
    const previous = existing ? await decryptAccount(existing, key) : null;
    const next: Account = {
      ...account,
      createdAt: previous?.createdAt ?? account.createdAt,
      updatedAt: Date.now(),
      shared: account.shared === true,
    };
    await db.putAccount(await encryptAccount(next, key));
    await afterAccountSaved(next, previous);
  });
  void syncNow();
  await reload();
  emit();
}

export async function deleteAccount(id: string): Promise<void> {
  await withSyncLock(async () => {
    const key = requireKey();
    const existing = (await db.listAccounts()).find((row) => row.id === id);
    const previous = existing ? await decryptAccount(existing, key) : null;
    revealedAccountIds.delete(id);
    await db.deleteAccount(id);
    if (previous) await afterAccountDeleted(previous);
  });
  void syncNow();
  await reload();
  emit();
}

export async function buildBackup(): Promise<BackupPlain> {
  const key = requireKey();
  const [storedCategories, storedEntries, accounts] = await Promise.all([db.listCategories(), db.listEntries(), plainAccounts(key)]);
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
    accounts,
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
    const stored = await materialize(data.categories, data.entries, key);
    const accounts = data.accounts !== undefined ? await sealAccounts(data.accounts, key) : await db.listAccounts();
    await db.replaceAll(settings, stored.categories, stored.entries, accounts);
    await clearTombstones();
    app.settings = settings;
    app.showSecrets = false;
  });
  void syncNow();
  await reload();
  emit();
}

export async function changePin(current: string, next: string): Promise<'ok' | 'bad'> {
  const settings = app.settings;
  const oldKey = app.key;
  if (!settings || !oldKey) return 'bad';
  const salt = b64ToBytes(settings.saltB64);
  const check = await pinMaterial(current, salt, settings.iterations);
  const same = timingSafeEqual(b64ToBytes(check.verifierB64), b64ToBytes(settings.verifierB64));
  if (!same) return 'bad';
  if (!/^\d{4,8}$/.test(next)) return 'bad';
  return withSyncLock(async () => {
    const newSalt = crypto.getRandomValues(new Uint8Array(16));
    const created = await pinMaterial(next, newSalt, KDF_ITERATIONS);
    const [storedCategories, storedEntries] = await Promise.all([db.listCategories(), db.listEntries()]);
    const plainCategories: Category[] = [];
    for (const stored of storedCategories) plainCategories.push(await decryptCategory(stored, stored.secret ? oldKey : null));
    const plainEntries: Entry[] = [];
    for (const stored of storedEntries) plainEntries.push(await decryptEntry(stored, stored.secret ? oldKey : null));
    const materialized = await materialize(plainCategories, plainEntries, created.key);
    const sealedAccounts = await sealAccounts(await plainAccounts(oldKey), created.key);
    const updated: Settings = {
      ...settings,
      saltB64: bufToB64(newSalt),
      verifierB64: created.verifierB64,
      iterations: KDF_ITERATIONS,
    };
    const extra = (await rewrapForNewPin(oldKey, created.key)) ?? {};
    await db.replaceAll(updated, materialized.categories, materialized.entries, sealedAccounts, extra);
    app.settings = updated;
    app.key = created.key;
    await reload();
    emit();
    return 'ok' as const;
  });
}

export async function updatePrefs(partial: Pick<Settings, 'idleMs' | 'hideLockMs'>): Promise<void> {
  if (!app.settings) return;
  app.settings = { ...app.settings, ...partial };
  await db.kvSet('settings', app.settings);
  resetIdle();
  emit();
}

export async function wipeAll(): Promise<void> {
  await withSyncLock(async () => {
    await forgetSync();
    await db.deleteDatabase();
  });
  app.settings = null;
  app.key = null;
  app.unlocked = false;
  app.showSecrets = false;
  app.categories = [];
  app.entries = [];
  app.accounts = [];
  concealAccounts();
  app.secretCategoryCount = 0;
  app.secretEntryCount = 0;
  pendingBackup = null;
  prefill = null;
  lockUi.mode = 'create';
  lockUi.pin = '';
  lockUi.firstPin = '';
  lockUi.error = '';
  lockUi.busy = false;
  lockUi.waitUntil = 0;
  emit();
}

bindSyncRefresh(async () => {
  if (!app.unlocked) return;
  await reload();
  emit();
});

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
