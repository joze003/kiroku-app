import { KDF_ITERATIONS, b64ToBytes, bufToB64 } from '../crypto';
import * as db from '../db';
import type { Account, Category, Entry } from '../types';
import { categoryToStored, decryptAccount, decryptCategory, decryptEntry, encryptAccount, encryptCategory, encryptEntry, entryToStored } from '../vault';
import { coupleKeyFromPassphrase, keyCheckMatches, makeInviteCode, normalizeInviteCode, normalizeServerUrl, sealKeyCheck, unwrapRawKey, wrapRawKey } from './crypto';
import { runSyncCycle, type CycleResult } from './engine';
import { explainSyncError } from './errors';
import { bindNotifyView, queueNotificationRefresh } from '../notify-sync';
import { isSharedAccount, isSharedCategory } from './merge';
import {
  createHousehold,
  createTransport,
  clientFor,
  dropClient,
  fetchOwnHousehold,
  joinHousehold,
  leaveMembership,
  listMembers,
  readHouseholdInvite,
  rotateInvite,
  sessionIdentity,
  sessionUserId,
  signInWithEmail,
  signOut,
  signUpWithEmail,
  subscribeRecords,
} from './supabase';
import {
  SYNC_SETTINGS_KEY,
  SYNC_TOMBSTONES_KEY,
  SyncError,
  emptySettings,
  type HouseholdMember,
  type SyncSettings,
  type Tombstone,
} from './types';

let settings: SyncSettings | null = null;
let vaultKey: CryptoKey | null = null;
let coupleKey: CryptoKey | null = null;
let lastError: string | null = null;
let recoveryError: string | null = null;
let members: HouseholdMember[] = [];
const tombstones = new Map<string, Tombstone>();
let refresh: (() => Promise<void>) | null = null;
let chain: Promise<void> = Promise.resolve();
let unlisten: (() => void) | null = null;
let timer = 0;
let debounceTimer = 0;
const statusListeners = new Set<() => void>();

export interface SyncViewState {
  url: string;
  anonKey: string;
  email: string;
  displayName: string;
  householdId: string | null;
  inviteCode: string | null;
  userId: string | null;
  hasCoupleKey: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  recoveryError: string | null;
  pendingDeletes: number;
  online: boolean;
  members: HouseholdMember[];
  fromBuild: boolean;
}

export function bindSyncRefresh(fn: () => Promise<void>): void {
  refresh = fn;
}

export function subscribeSync(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

function notifyStatus(): void {
  for (const listener of statusListeners) listener();
}

export function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function builtinServer(): { url: string; anonKey: string } {
  return {
    url: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
    anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
  };
}

function parseSettings(value: unknown): SyncSettings | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<SyncSettings>;
  if (row.v !== 1 || typeof row.supabaseUrl !== 'string' || typeof row.supabaseAnonKey !== 'string') return null;
  return {
    ...emptySettings(),
    ...row,
    v: 1,
    email: typeof row.email === 'string' ? row.email : '',
    displayName: typeof row.displayName === 'string' ? row.displayName : '',
    userId: typeof row.userId === 'string' ? row.userId : null,
    householdId: typeof row.householdId === 'string' ? row.householdId : null,
    inviteCode: typeof row.inviteCode === 'string' ? row.inviteCode : null,
    kdfSaltB64: typeof row.kdfSaltB64 === 'string' ? row.kdfSaltB64 : null,
    kdfIterations: typeof row.kdfIterations === 'number' ? row.kdfIterations : null,
    keyCheckIv: typeof row.keyCheckIv === 'string' ? row.keyCheckIv : null,
    keyCheckCt: typeof row.keyCheckCt === 'string' ? row.keyCheckCt : null,
    wrappedKeyIv: typeof row.wrappedKeyIv === 'string' ? row.wrappedKeyIv : null,
    wrappedKeyCt: typeof row.wrappedKeyCt === 'string' ? row.wrappedKeyCt : null,
    lastSyncAt: typeof row.lastSyncAt === 'number' ? row.lastSyncAt : null,
  };
}

function rememberTombstones(items: Tombstone[]): void {
  for (const item of items) {
    const key = `${item.kind}:${item.id}`;
    const prev = tombstones.get(key);
    if (!prev || item.updatedAt >= prev.updatedAt) tombstones.set(key, item);
  }
}

async function saveTombstones(): Promise<void> {
  await db.kvSet(SYNC_TOMBSTONES_KEY, [...tombstones.values()]);
}

/** Drop a delete so a restored row can sync. Caller must already hold withSyncLock. */
export async function dropEntryTombstone(id: string): Promise<void> {
  tombstones.delete(`entry:${id}`);
  await saveTombstones();
}

async function saveSettings(): Promise<void> {
  if (settings) await db.kvSet(SYNC_SETTINGS_KEY, settings);
}

export async function loadSyncSettings(): Promise<void> {
  settings = parseSettings(await db.kvGet(SYNC_SETTINGS_KEY));
  tombstones.clear();
  const stored = await db.kvGet<Tombstone[]>(SYNC_TOMBSTONES_KEY);
  if (!Array.isArray(stored)) return;
  for (const tomb of stored) {
    if (!tomb || (tomb.kind !== 'category' && tomb.kind !== 'entry' && tomb.kind !== 'account') || typeof tomb.id !== 'string') continue;
    if (typeof tomb.updatedAt !== 'number') continue;
    tombstones.set(`${tomb.kind}:${tomb.id}`, {
      kind: tomb.kind,
      id: tomb.id,
      categoryId: tomb.categoryId ?? null,
      updatedAt: tomb.updatedAt,
    });
  }
}

export function getSyncView(): SyncViewState {
  const builtin = builtinServer();
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  return {
    url: settings?.supabaseUrl || builtin.url,
    anonKey: settings?.supabaseAnonKey || builtin.anonKey,
    email: settings?.email ?? '',
    displayName: settings?.displayName ?? '',
    householdId: settings?.householdId ?? null,
    inviteCode: settings?.inviteCode ?? null,
    userId: settings?.userId ?? null,
    hasCoupleKey: !!coupleKey,
    lastSyncAt: settings?.lastSyncAt ?? null,
    lastError,
    recoveryError,
    pendingDeletes: tombstones.size,
    online,
    members: members.map((member) => ({ ...member })),
    fromBuild: !!(builtin.url && builtin.anonKey),
  };
}

function disarm(): void {
  unlisten?.();
  unlisten = null;
  if (typeof window !== 'undefined') {
    window.clearInterval(timer);
    window.clearTimeout(debounceTimer);
  }
  timer = 0;
  debounceTimer = 0;
}

function schedule(): void {
  if (typeof window === 'undefined') {
    void syncNow();
    return;
  }
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    void syncNow();
  }, 500);
}

function arm(): void {
  if (typeof window === 'undefined') return;
  if (!timer) timer = window.setInterval(() => void syncNow(), 25_000);
  if (unlisten || !coupleKey || !settings?.householdId || !settings.supabaseUrl || !settings.supabaseAnonKey) return;
  try {
    const client = clientFor(settings.supabaseUrl, settings.supabaseAnonKey);
    unlisten = subscribeRecords(client, settings.householdId, () => schedule());
  } catch (error) {
    console.error(error);
  }
}

const FOREGROUND_SYNC_MS = 3_000;
let lastForegroundAt = 0;

function restartRealtime(): void {
  if (typeof window === 'undefined') return;
  if (unlisten) {
    unlisten();
    unlisten = null;
  }
  if (timer) {
    window.clearInterval(timer);
    timer = 0;
  }
  arm();
}

/** iOS suspends timers and drops the Realtime socket while a PWA is backgrounded. */
async function resumeFromForeground(): Promise<void> {
  if (settings?.supabaseUrl && settings.supabaseAnonKey && (!settings.householdId || !coupleKey)) {
    try {
      const userId = await refreshSession();
      if (userId) await recoverHousehold();
    } catch {
      /* recoverHousehold already recorded the error */
    }
  }
  restartRealtime();
  void syncNow();
}

function onForeground(): void {
  const now = Date.now();
  if (now - lastForegroundAt < FOREGROUND_SYNC_MS) return;
  lastForegroundAt = now;
  void resumeFromForeground();
}

export function bindSyncLifecycle(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('online', () => {
    notifyStatus();
    void syncNow();
  });
  window.addEventListener('offline', () => notifyStatus());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onForeground();
  });
  window.addEventListener('pageshow', () => onForeground());
  window.addEventListener('focus', () => onForeground());
}

export function assignAuthor(entry: Entry, category: Category): Entry {
  const currentName = entry.authorName?.trim();
  const cleaned = currentName === 'なまえ' ? { ...entry, authorName: undefined } : entry;
  if (!isSharedCategory(category) || cleaned.authorId || !settings?.userId) return cleaned;
  const displayName = settings.displayName.trim().slice(0, 40);
  return { ...cleaned, authorId: settings.userId, ...(displayName && displayName !== 'なまえ' ? { authorName: displayName } : {}) };
}

async function loadPlain(): Promise<{ categories: Category[]; entries: Entry[]; accounts: Account[] }> {
  const key = vaultKey;
  if (!key) throw new SyncError('locked', 'まだ準備中だよ');
  const storedCategories = await db.listCategories();
  const storedEntries = await db.listEntries();
  const storedAccounts = await db.listAccounts();
  const categories: Category[] = [];
  for (const stored of storedCategories) categories.push(await decryptCategory(stored, stored.secret ? key : null));
  const entries: Entry[] = [];
  for (const stored of storedEntries) entries.push(await decryptEntry(stored, stored.secret ? key : null));
  const accounts: Account[] = [];
  for (const stored of storedAccounts) accounts.push(await decryptAccount(stored, key));
  return { categories, entries, accounts };
}

export async function stampUnownedShared(): Promise<void> {
  if (!vaultKey || !settings?.userId) return;
  const { categories, entries } = await loadPlain();
  const byId = new Map(categories.map((category) => [category.id, category]));
  for (const entry of entries) {
    const category = byId.get(entry.categoryId);
    if (!category || !isSharedCategory(category) || entry.authorId) continue;
    entry.authorId = settings.userId;
    const displayName = settings.displayName.trim().slice(0, 40);
    if (displayName && displayName !== 'なまえ') entry.authorName = displayName;
    else delete entry.authorName;
    entry.updatedAt = Date.now();
    await db.putEntry(category.secret ? await encryptEntry(entry, vaultKey) : entryToStored(entry));
  }
}

async function persistCycle(result: CycleResult, nextSettings: SyncSettings): Promise<void> {
  const key = vaultKey;
  if (!key) return;
  const putCategories = [];
  for (const id of result.upsertCategoryIds) {
    const category = result.categories.find((item) => item.id === id);
    if (!category) continue;
    putCategories.push(category.secret ? await encryptCategory(category, key) : categoryToStored(category));
  }
  const putEntries = [];
  for (const id of result.upsertEntryIds) {
    const entry = result.entries.find((item) => item.id === id);
    if (!entry) continue;
    const category = result.categories.find((item) => item.id === entry.categoryId);
    putEntries.push(category?.secret ? await encryptEntry(entry, key) : entryToStored(entry));
  }
  const putAccounts = [];
  for (const id of result.upsertAccountIds) {
    const account = result.accounts.find((item) => item.id === id);
    if (!account) continue;
    putAccounts.push(await encryptAccount(account, key));
  }
  await db.applySyncBatch({
    deleteEntryIds: result.deleteEntryIds,
    deleteCategoryIds: result.deleteCategoryIds,
    deleteAccountIds: result.deleteAccountIds,
    putCategories,
    putEntries,
    putAccounts,
    tombstones: result.tombstones,
    syncSettings: nextSettings,
  });
  tombstones.clear();
  for (const tomb of result.tombstones) tombstones.set(`${tomb.kind}:${tomb.id}`, tomb);
  settings = nextSettings;
}

async function cycle(): Promise<void> {
  if (!vaultKey || !coupleKey || !settings?.householdId || !settings.userId || !settings.supabaseUrl || !settings.supabaseAnonKey) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyStatus();
    return;
  }
  try {
    const plain = await loadPlain();
    const client = clientFor(settings.supabaseUrl, settings.supabaseAnonKey);
    const result = await runSyncCycle({
      transport: createTransport(client, settings.householdId),
      key: coupleKey,
      selfId: settings.userId,
      categories: plain.categories,
      entries: plain.entries,
      accounts: plain.accounts,
      tombstones: [...tombstones.values()],
    });
    const next = { ...settings, lastSyncAt: result.pushFailed ? settings.lastSyncAt : Date.now() };
    if (result.pushFailed) lastError = '送信できなかった。あとで再送するよ';
    else {
      lastError = null;
      recoveryError = null;
    }
    await persistCycle(result, next);
    const changed =
      result.upsertCategoryIds.length +
      result.upsertEntryIds.length +
      result.upsertAccountIds.length +
      result.deleteCategoryIds.length +
      result.deleteEntryIds.length +
      result.deleteAccountIds.length;
    if (changed && refresh) {
      try {
        await refresh();
      } catch (error) {
        console.error(error);
      }
    }
    notifyStatus();
    queueNotificationRefresh();
  } catch (error) {
    console.error(error);
    lastError = explainSyncError(error);
    notifyStatus();
  }
}

export function syncNow(): Promise<void> {
  return withSyncLock(() => cycle());
}

export async function unlockSync(key: CryptoKey): Promise<void> {
  vaultKey = key;
  bindNotifyView(getSyncView);
  await loadSyncSettings();
  if (settings?.wrappedKeyIv && settings.wrappedKeyCt) {
    try {
      coupleKey = await unwrapRawKey(settings.wrappedKeyIv, settings.wrappedKeyCt, key);
      lastError = null;
    } catch (error) {
      console.error(error);
      coupleKey = null;
      lastError = '合言葉の鍵をひらけなかった。設定でもう一度いれてね';
    }
  } else {
    coupleKey = null;
  }
  if (!settings?.householdId && settings?.supabaseUrl && settings.supabaseAnonKey) {
    try {
      const userId = await refreshSession();
      if (userId) await recoverHousehold();
    } catch {
      /* recoverHousehold already recorded the error */
    }
  }
  if (coupleKey) {
    try {
      await stampUnownedShared();
    } catch (error) {
      console.error(error);
    }
  }
  arm();
  notifyStatus();
  if (coupleKey) void syncNow();
}

export async function clearTombstones(): Promise<void> {
  tombstones.clear();
  await db.kvSet(SYNC_TOMBSTONES_KEY, []);
}

export async function forgetSync(): Promise<void> {
  const current = settings;
  disarm();
  coupleKey = null;
  vaultKey = null;
  bindNotifyView(getSyncView);
  tombstones.clear();
  members = [];
  settings = null;
  lastError = null;
  if (current?.supabaseUrl && current.supabaseAnonKey) {
    try {
      await signOut(clientFor(current.supabaseUrl, current.supabaseAnonKey));
    } catch {
      /* the local notebook is still wiped */
    }
    dropClient();
  }
}

export async function saveServer(url: string, anonKey: string): Promise<void> {
  const normalized = normalizeServerUrl(url);
  if (!normalized) throw new SyncError('server', 'URLは https://….supabase.co の形にしてね');
  const key = anonKey.trim();
  if (key.length < 20) throw new SyncError('server', 'anon key を貼り付けてね');
  if (settings && (settings.supabaseUrl !== normalized || settings.supabaseAnonKey !== key)) {
    try {
      await signOut(clientFor(settings.supabaseUrl, settings.supabaseAnonKey));
    } catch {
      /* the previous project may already be unreachable */
    }
    dropClient();
    settings = { ...emptySettings(normalized, key), email: settings.email, displayName: settings.displayName };
  } else {
    settings = { ...(settings ?? emptySettings()), supabaseUrl: normalized, supabaseAnonKey: key };
  }
  await saveSettings();
  notifyStatus();
}

function requireSettings(): SyncSettings {
  if (!settings?.supabaseUrl || !settings.supabaseAnonKey) throw new SyncError('server', '先にサーバーを入れてね');
  return settings;
}

export async function registerAccount(email: string, password: string, displayName: string): Promise<'session' | 'confirm'> {
  const current = requireSettings();
  const trimmed = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) throw new SyncError('email', 'メールアドレスを確認してね');
  if (password.length < 8) throw new SyncError('short', 'パスワードは8文字以上にしてね');
  const name = displayName.trim().slice(0, 40);
  const client = clientFor(current.supabaseUrl, current.supabaseAnonKey);
  const result = await signUpWithEmail(client, trimmed, password);
  const userId = await sessionUserId(client);
  settings = { ...current, email: trimmed, displayName: name, userId };
  await saveSettings();
  return result;
}

export async function loginAccount(email: string, password: string): Promise<void> {
  const current = requireSettings();
  const trimmed = email.trim();
  if (password.length < 8) throw new SyncError('short', 'パスワードは8文字以上にしてね');
  const client = clientFor(current.supabaseUrl, current.supabaseAnonKey);
  const userId = await signInWithEmail(client, trimmed, password);
  const switched = current.userId && current.userId !== userId;
  settings = switched
    ? { ...emptySettings(current.supabaseUrl, current.supabaseAnonKey), email: trimmed, displayName: current.displayName, userId }
    : { ...current, email: trimmed, userId };
  if (switched) coupleKey = null;
  await saveSettings();
}

export async function refreshSession(): Promise<string | null> {
  if (!settings?.supabaseUrl || !settings.supabaseAnonKey) return null;
  try {
    const identity = await sessionIdentity(clientFor(settings.supabaseUrl, settings.supabaseAnonKey));
    if (!identity) return null;
    const sameUser = settings.userId === identity.id;
    const email = identity.email || (sameUser ? settings.email : '');
    if (settings.userId && !sameUser) {
      settings = {
        ...emptySettings(settings.supabaseUrl, settings.supabaseAnonKey),
        email,
        displayName: settings.displayName,
        userId: identity.id,
      };
      coupleKey = null;
      await saveSettings();
    } else if (!sameUser || settings.email !== email) {
      settings = { ...settings, userId: identity.id, email };
      await saveSettings();
    }
    return identity.id;
  } catch (error) {
    console.error(error);
    lastError = explainSyncError(error);
    notifyStatus();
    return null;
  }
}

async function requireReadyClient(): Promise<{ client: ReturnType<typeof clientFor>; userId: string }> {
  if (!vaultKey) throw new SyncError('locked', 'まだ準備中だよ');
  const current = requireSettings();
  const client = clientFor(current.supabaseUrl, current.supabaseAnonKey);
  const userId = await sessionUserId(client);
  if (!userId) throw new SyncError('auth', 'ログインしてね');
  return { client, userId };
}

function clearRecoveryError(): void {
  if (!recoveryError) return;
  if (lastError === recoveryError) lastError = null;
  recoveryError = null;
  notifyStatus();
}

async function adoptOwnHousehold(found: Awaited<ReturnType<typeof fetchOwnHousehold>>): Promise<void> {
  if (!found || !settings) return;
  const hadHousehold = !!settings.householdId;
  const same = settings.householdId === found.id;
  if (hadHousehold && !same) coupleKey = null;
  settings = {
    ...settings,
    householdId: found.id,
    inviteCode: found.inviteCode || null,
    kdfSaltB64: found.kdfSalt,
    kdfIterations: found.kdfIterations,
    keyCheckIv: found.keyCheckIv,
    keyCheckCt: found.keyCheckCt,
    wrappedKeyIv: !hadHousehold || same ? settings.wrappedKeyIv : null,
    wrappedKeyCt: !hadHousehold || same ? settings.wrappedKeyCt : null,
  };
  members = found.members.map((member) => ({ ...member }));
  await saveSettings();
  clearRecoveryError();
  notifyStatus();
}

/** Copy a server household onto this device when local sync state has no house, or no couple key yet. */
export async function recoverHousehold(): Promise<void> {
  if (!settings?.supabaseUrl || !settings.supabaseAnonKey) return;
  if (settings.householdId && coupleKey && settings.kdfSaltB64 && settings.keyCheckIv && settings.keyCheckCt) {
    clearRecoveryError();
    return;
  }
  try {
    const found = await fetchOwnHousehold(clientFor(settings.supabaseUrl, settings.supabaseAnonKey));
    if (!found) {
      clearRecoveryError();
      return;
    }
    await adoptOwnHousehold(found);
  } catch (error) {
    console.error(error);
    const message = explainSyncError(error);
    recoveryError = message;
    lastError = message;
    notifyStatus();
    throw error;
  }
}

export async function createHome(displayName: string, passphrase: string): Promise<void> {
  await withSyncLock(async () => {
    const { client, userId } = await requireReadyClient();
    const existing = await fetchOwnHousehold(client);
    if (existing) {
      await adoptOwnHousehold(existing);
      throw new SyncError('reconnect', 'このアカウントは、もう家に入ってる。合言葉でひらいてね');
    }
    const name = displayName.trim().slice(0, 40);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const derived = await coupleKeyFromPassphrase(passphrase, salt, KDF_ITERATIONS);
    try {
      const check = await sealKeyCheck(derived.key);
      let created: Awaited<ReturnType<typeof createHousehold>> | null = null;
      let code = makeInviteCode();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          created = await createHousehold(client, {
            id: crypto.randomUUID(),
            inviteCode: code,
            kdfSalt: bufToB64(salt),
            kdfIterations: KDF_ITERATIONS,
            keyCheckIv: check.iv,
            keyCheckCt: check.ct,
            displayName: name,
          });
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : '';
          if (/already in household/i.test(message)) {
            const found = await fetchOwnHousehold(client);
            if (found) {
              await adoptOwnHousehold(found);
              throw new SyncError('reconnect', 'このアカウントは、もう家に入ってる。合言葉でひらいてね');
            }
          }
          if (!/duplicate|invite_code|23505/i.test(message) || attempt === 2) throw error;
          code = makeInviteCode();
        }
      }
      if (!created || !vaultKey) throw new SyncError('household', '家をつくれなかった');
      const wrapped = await wrapRawKey(derived.raw, vaultKey);
      settings = {
        ...(settings ?? emptySettings()),
        displayName: name,
        userId,
        householdId: created.household_id,
        inviteCode: created.invite_code,
        kdfSaltB64: created.kdf_salt,
        kdfIterations: created.kdf_iterations,
        keyCheckIv: check.iv,
        keyCheckCt: check.ct,
        wrappedKeyIv: wrapped.iv,
        wrappedKeyCt: wrapped.ct,
        lastSyncAt: null,
      };
      coupleKey = derived.key;
      await saveSettings();
      await stampUnownedShared();
      arm();
      notifyStatus();
    } finally {
      derived.raw.fill(0);
    }
  });
  void syncNow();
}

export async function joinHome(code: string, displayName: string, passphrase: string): Promise<void> {
  await withSyncLock(async () => {
    const { client, userId } = await requireReadyClient();
    const name = displayName.trim().slice(0, 40);
    const existing = await fetchOwnHousehold(client);
    if (existing) {
      await adoptOwnHousehold(existing);
      if (!coupleKey || !settings) {
        throw new SyncError('reconnect', 'このアカウントは、もう家に入ってる。合言葉でひらいてね');
      }
      settings = { ...settings, displayName: name, userId };
      await saveSettings();
      await stampUnownedShared();
      arm();
      notifyStatus();
      return;
    }
    const normalized = normalizeInviteCode(code);
    if (normalized.length < 8) throw new SyncError('invite', '招待コードを確認してね');
    const row = await joinHousehold(client, normalized, name);
    settings = {
      ...(settings ?? emptySettings()),
      displayName: name,
      userId,
      householdId: row.household_id,
      inviteCode: row.invite_code,
      kdfSaltB64: row.kdf_salt,
      kdfIterations: row.kdf_iterations,
      keyCheckIv: row.key_check_iv,
      keyCheckCt: row.key_check_ct,
      wrappedKeyIv: null,
      wrappedKeyCt: null,
      lastSyncAt: null,
    };
    await saveSettings();
    const derived = await coupleKeyFromPassphrase(passphrase, b64ToBytes(row.kdf_salt), row.kdf_iterations);
    try {
      const ok = await keyCheckMatches(row.key_check_iv, row.key_check_ct, derived.key);
      if (!ok || !vaultKey) throw new SyncError('passphrase', '合言葉が違うみたい');
      const wrapped = await wrapRawKey(derived.raw, vaultKey);
      settings = { ...settings, wrappedKeyIv: wrapped.iv, wrappedKeyCt: wrapped.ct };
      coupleKey = derived.key;
      await saveSettings();
      await stampUnownedShared();
      arm();
      notifyStatus();
    } finally {
      derived.raw.fill(0);
    }
  });
  void syncNow();
}

export async function retryPassphrase(passphrase: string): Promise<void> {
  await withSyncLock(async () => {
    if (!vaultKey || !settings?.kdfSaltB64 || !settings.kdfIterations || !settings.keyCheckIv || !settings.keyCheckCt) {
      throw new SyncError('household', '先に招待コードで参加してね');
    }
    const derived = await coupleKeyFromPassphrase(passphrase, b64ToBytes(settings.kdfSaltB64), settings.kdfIterations);
    try {
      const matches = await keyCheckMatches(settings.keyCheckIv, settings.keyCheckCt, derived.key);
      if (!matches) throw new SyncError('passphrase', '合言葉が違うみたい');
      const wrapped = await wrapRawKey(derived.raw, vaultKey);
      settings = { ...settings, wrappedKeyIv: wrapped.iv, wrappedKeyCt: wrapped.ct };
      coupleKey = derived.key;
      await saveSettings();
      await stampUnownedShared();
      arm();
      notifyStatus();
    } finally {
      derived.raw.fill(0);
    }
  });
  void syncNow();
}

export async function rotateInviteCode(): Promise<string> {
  return withSyncLock(async () => {
    if (!settings?.householdId || !settings.supabaseUrl || !settings.supabaseAnonKey) throw new SyncError('household', 'まだ家がないよ');
    const code = makeInviteCode();
    await rotateInvite(clientFor(settings.supabaseUrl, settings.supabaseAnonKey), settings.householdId, code);
    settings = { ...settings, inviteCode: code };
    await saveSettings();
    notifyStatus();
    return code;
  });
}

export async function refreshMembers(): Promise<void> {
  if (!settings?.householdId || !settings.supabaseUrl || !settings.supabaseAnonKey) return;
  const client = clientFor(settings.supabaseUrl, settings.supabaseAnonKey);
  const householdId = settings.householdId;
  try {
    members = await listMembers(client, householdId);
  } catch (error) {
    console.error(error);
  }
  try {
    const invite = await readHouseholdInvite(client, householdId);
    if (invite && settings?.householdId === householdId && settings.inviteCode !== invite) {
      settings = { ...settings, inviteCode: invite };
      await saveSettings();
    }
  } catch (error) {
    console.error(error);
  }
  notifyStatus();
}

export async function leaveHome(options?: { keepSession?: boolean }): Promise<void> {
  const keepSession = options?.keepSession === true;
  await withSyncLock(async () => {
    if (settings?.householdId && settings.userId && settings.supabaseUrl && settings.supabaseAnonKey) {
      try {
        await leaveMembership(clientFor(settings.supabaseUrl, settings.supabaseAnonKey), settings.householdId, settings.userId);
      } catch (error) {
        console.error(error);
        if (keepSession) throw new SyncError('household', explainSyncError(error));
      }
    }
    disarm();
    coupleKey = null;
    tombstones.clear();
    members = [];
    if (!keepSession && settings?.supabaseUrl && settings.supabaseAnonKey) {
      try {
        await signOut(clientFor(settings.supabaseUrl, settings.supabaseAnonKey));
      } catch {
        /* local sync state is cleared either way */
      }
    }
    if (settings) {
      const base = emptySettings(settings.supabaseUrl, settings.supabaseAnonKey);
      settings = keepSession
        ? { ...base, email: settings.email, displayName: settings.displayName, userId: settings.userId }
        : { ...base, email: settings.email, displayName: settings.displayName };
      await saveSettings();
    }
    await db.kvSet(SYNC_TOMBSTONES_KEY, []);
    lastError = null;
    notifyStatus();
  });
}

export async function afterAccountSaved(next: Account, previous: Account | null): Promise<void> {
  const was = previous ? isSharedAccount(previous) : false;
  if (was && !isSharedAccount(next)) {
    rememberTombstones([{ kind: 'account', id: next.id, categoryId: null, updatedAt: next.updatedAt }]);
    await saveTombstones();
  }
}

export async function afterAccountDeleted(account: Account): Promise<void> {
  if (!isSharedAccount(account)) return;
  rememberTombstones([{ kind: 'account', id: account.id, categoryId: null, updatedAt: Date.now() }]);
  await saveTombstones();
}

export async function afterCategorySaved(next: Category, previous: Category | null): Promise<void> {
  const was = previous ? isSharedCategory(previous) : false;
  const now = isSharedCategory(next);
  if (was && !now) {
    const storedEntries = await db.entriesByCategory(next.id);
    const at = next.updatedAt ?? Date.now();
    rememberTombstones([
      { kind: 'category', id: next.id, categoryId: null, updatedAt: at },
      ...storedEntries.map((entry) => ({ kind: 'entry' as const, id: entry.id, categoryId: next.id, updatedAt: at })),
    ]);
    await saveTombstones();
    return;
  }
  if (now) await stampUnownedShared();
}

export async function afterEntryDeleted(entry: Entry, category: Category): Promise<void> {
  if (!isSharedCategory(category)) return;
  rememberTombstones([{ kind: 'entry', id: entry.id, categoryId: category.id, updatedAt: Date.now() }]);
  await saveTombstones();
}

export async function afterCategoryDeleted(category: Category, entryIds: string[]): Promise<void> {
  if (!isSharedCategory(category)) return;
  const at = Date.now();
  rememberTombstones([
    { kind: 'category', id: category.id, categoryId: null, updatedAt: at },
    ...entryIds.map((id) => ({ kind: 'entry' as const, id, categoryId: category.id, updatedAt: at })),
  ]);
  await saveTombstones();
}
