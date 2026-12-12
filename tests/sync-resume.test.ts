import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importAesKey } from '../src/crypto';
import { wrapRawKey } from '../src/sync/crypto';

const mocks = vi.hoisted(() => ({
  kvGet: vi.fn(),
  kvSet: vi.fn(),
  listCategories: vi.fn(),
  listEntries: vi.fn(),
  listAccounts: vi.fn(),
  putEntry: vi.fn(),
  applySyncBatch: vi.fn(),
  fetchOwnHousehold: vi.fn(),
  joinHousehold: vi.fn(),
  sessionIdentity: vi.fn(),
  sessionUserId: vi.fn(),
  clientFor: vi.fn(() => ({})),
  subscribeRecords: vi.fn(),
  createTransport: vi.fn(),
  pullRecords: vi.fn(),
  pushRecords: vi.fn(),
}));

vi.mock('../src/db', () => ({
  kvGet: mocks.kvGet,
  kvSet: mocks.kvSet,
  listCategories: mocks.listCategories,
  listEntries: mocks.listEntries,
  listAccounts: mocks.listAccounts,
  putEntry: mocks.putEntry,
  applySyncBatch: mocks.applySyncBatch,
}));

vi.mock('../src/sync/supabase', () => ({
  createHousehold: vi.fn(),
  createTransport: mocks.createTransport,
  clientFor: mocks.clientFor,
  dropClient: vi.fn(),
  fetchOwnHousehold: mocks.fetchOwnHousehold,
  joinHousehold: mocks.joinHousehold,
  leaveMembership: vi.fn(),
  listMembers: vi.fn(async () => []),
  readHouseholdInvite: vi.fn(async () => null),
  rotateInvite: vi.fn(),
  sessionIdentity: mocks.sessionIdentity,
  sessionUserId: mocks.sessionUserId,
  signInWithEmail: vi.fn(),
  signOut: vi.fn(),
  signUpWithEmail: vi.fn(),
  subscribeRecords: mocks.subscribeRecords,
}));

const found = {
  id: '11111111-1111-4111-8111-111111111111',
  inviteCode: 'ABCD2345',
  kdfSalt: 'c2FsdA==',
  kdfIterations: 1000,
  keyCheckIv: 'aXY=',
  keyCheckCt: 'Y3Q=',
  members: [{ userId: 'user-1', displayName: 'たろう' }],
};

function baseSettings(patch: Record<string, unknown> = {}) {
  return {
    v: 1,
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'x'.repeat(24),
    email: 'taro@example.com',
    displayName: 'たろう',
    userId: 'user-1',
    householdId: null,
    inviteCode: null,
    kdfSaltB64: null,
    kdfIterations: null,
    keyCheckIv: null,
    keyCheckCt: null,
    wrappedKeyIv: null,
    wrappedKeyCt: null,
    lastSyncAt: null,
    ...patch,
  };
}

let now = 10_000;
let currentSettings = baseSettings();
let controller: typeof import('../src/sync/controller');

function installBrowser() {
  const windowListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const documentStub = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener(type: string, fn: () => void) {
      const set = docListeners.get(type) ?? new Set<() => void>();
      set.add(fn);
      docListeners.set(type, set);
    },
    removeEventListener(type: string, fn: () => void) {
      docListeners.get(type)?.delete(fn);
    },
  };
  const windowStub = {
    addEventListener(type: string, fn: () => void) {
      const set = windowListeners.get(type) ?? new Set<() => void>();
      set.add(fn);
      windowListeners.set(type, set);
    },
    removeEventListener(type: string, fn: () => void) {
      windowListeners.get(type)?.delete(fn);
    },
    setInterval: () => 1,
    clearInterval: () => undefined,
    setTimeout: () => 1,
    clearTimeout: () => undefined,
  };
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('document', documentStub);
  vi.stubGlobal('navigator', { onLine: true });
  return {
    document: documentStub,
    emitWindow(type: string) {
      for (const fn of windowListeners.get(type) ?? []) fn();
    },
    emitDocument(type: string) {
      for (const fn of docListeners.get(type) ?? []) fn();
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function vaultKey(): Promise<CryptoKey> {
  return importAesKey(crypto.getRandomValues(new Uint8Array(32)));
}

beforeEach(async () => {
  vi.clearAllMocks();
  now = 10_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  currentSettings = baseSettings();
  mocks.kvGet.mockImplementation(async (key: string) => {
    if (key === 'sync-settings') return currentSettings;
    if (key === 'sync-tombstones') return [];
    return undefined;
  });
  mocks.kvSet.mockResolvedValue(undefined);
  mocks.listCategories.mockResolvedValue([]);
  mocks.listEntries.mockResolvedValue([]);
  mocks.listAccounts.mockResolvedValue([]);
  mocks.applySyncBatch.mockResolvedValue(undefined);
  mocks.sessionIdentity.mockResolvedValue({ id: 'user-1', email: 'taro@example.com' });
  mocks.sessionUserId.mockResolvedValue('user-1');
  mocks.clientFor.mockReturnValue({});
  mocks.fetchOwnHousehold.mockResolvedValue(null);
  mocks.subscribeRecords.mockImplementation(() => () => undefined);
  mocks.pullRecords.mockResolvedValue([]);
  mocks.pushRecords.mockResolvedValue(undefined);
  mocks.createTransport.mockImplementation(() => ({
    pullRecords: mocks.pullRecords,
    pushRecords: mocks.pushRecords,
  }));
  vi.resetModules();
  controller = await import('../src/sync/controller');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('same-account household recovery', () => {
  it('adopts the server household on launch when this account is already a member', async () => {
    mocks.fetchOwnHousehold.mockResolvedValue(found);
    await controller.unlockSync(await vaultKey());
    expect(controller.getSyncView().householdId).toBe(found.id);
    expect(controller.getSyncView().hasCoupleKey).toBe(false);
    expect(mocks.pullRecords).not.toHaveBeenCalled();
    expect(mocks.joinHousehold).not.toHaveBeenCalled();
  });

  it('keeps a local couple key and syncs after the household id is restored', async () => {
    const key = await vaultKey();
    const wrapped = await wrapRawKey(crypto.getRandomValues(new Uint8Array(32)), key);
    currentSettings = baseSettings({ wrappedKeyIv: wrapped.iv, wrappedKeyCt: wrapped.ct });
    mocks.fetchOwnHousehold.mockResolvedValue(found);
    await controller.unlockSync(key);
    await settle();
    const view = controller.getSyncView();
    expect(view.householdId).toBe(found.id);
    expect(view.hasCoupleKey).toBe(true);
    expect(mocks.pullRecords).toHaveBeenCalled();
  });

  it('does not look up a household when there is no session, or one is already saved', async () => {
    mocks.sessionIdentity.mockResolvedValue(null);
    await controller.unlockSync(await vaultKey());
    expect(mocks.fetchOwnHousehold).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mocks.sessionIdentity.mockResolvedValue({ id: 'user-1', email: 'taro@example.com' });
    currentSettings = baseSettings({ householdId: found.id });
    await controller.unlockSync(await vaultKey());
    expect(mocks.fetchOwnHousehold).not.toHaveBeenCalled();
  });

  it('surfaces a recovery failure and clears it once the household can be read', async () => {
    mocks.fetchOwnHousehold.mockRejectedValue(new Error('column reference "household_id" is ambiguous'));
    await controller.unlockSync(await vaultKey());
    expect(controller.getSyncView().recoveryError).toBe('家の情報を読み込めなかった。もう一度ためしてね');
    await expect(controller.recoverHousehold()).rejects.toThrow(/ambiguous/);

    mocks.fetchOwnHousehold.mockResolvedValue(found);
    await controller.recoverHousehold();
    expect(controller.getSyncView().recoveryError).toBeNull();
    expect(controller.getSyncView().householdId).toBe(found.id);
  });

  it('adopts an existing household in join without calling join_household', async () => {
    mocks.fetchOwnHousehold.mockResolvedValueOnce(null);
    await controller.unlockSync(await vaultKey());
    mocks.fetchOwnHousehold.mockResolvedValue(found);
    await expect(controller.joinHome('ZZ', 'はなこ', 'x')).rejects.toMatchObject({ code: 'reconnect' });
    expect(mocks.joinHousehold).not.toHaveBeenCalled();
    expect(controller.getSyncView().householdId).toBe(found.id);
    expect(controller.getSyncView().hasCoupleKey).toBe(false);
  });

  it('still calls join_household when this account has no household yet', async () => {
    await controller.unlockSync(await vaultKey());
    mocks.joinHousehold.mockRejectedValue(new Error('invalid invite'));
    await expect(controller.joinHome('ABCD2345', 'たろう', 'passphrase1')).rejects.toThrow(/invalid invite/);
    expect(mocks.joinHousehold).toHaveBeenCalledWith(expect.anything(), 'ABCD2345', 'たろう');
  });
});

describe('foreground sync', () => {
  it('recovers on resume, and ignores hidden or repeated foreground events inside 3 seconds', async () => {
    const browser = installBrowser();
    mocks.fetchOwnHousehold.mockResolvedValue(found);
    await controller.unlockSync(await vaultKey());
    expect(mocks.fetchOwnHousehold).toHaveBeenCalledTimes(1);
    controller.bindSyncLifecycle();
    mocks.fetchOwnHousehold.mockClear();

    browser.document.visibilityState = 'visible';
    browser.emitDocument('visibilitychange');
    await settle();
    expect(mocks.fetchOwnHousehold).toHaveBeenCalledTimes(1);

    browser.emitWindow('focus');
    await settle();
    expect(mocks.fetchOwnHousehold).toHaveBeenCalledTimes(1);

    now += 3_000;
    browser.emitWindow('pageshow');
    await settle();
    expect(mocks.fetchOwnHousehold).toHaveBeenCalledTimes(2);

    browser.document.visibilityState = 'hidden';
    now += 3_000;
    browser.emitDocument('visibilitychange');
    await settle();
    expect(mocks.fetchOwnHousehold).toHaveBeenCalledTimes(2);
  });

  it('restarts realtime and syncs when the app returns, without stacking inside the throttle', async () => {
    const key = await vaultKey();
    const wrapped = await wrapRawKey(crypto.getRandomValues(new Uint8Array(32)), key);
    currentSettings = baseSettings({
      householdId: found.id,
      inviteCode: found.inviteCode,
      kdfSaltB64: found.kdfSalt,
      kdfIterations: found.kdfIterations,
      keyCheckIv: found.keyCheckIv,
      keyCheckCt: found.keyCheckCt,
      wrappedKeyIv: wrapped.iv,
      wrappedKeyCt: wrapped.ct,
    });
    const browser = installBrowser();
    await controller.unlockSync(key);
    await settle();
    expect(controller.getSyncView().hasCoupleKey).toBe(true);
    expect(mocks.subscribeRecords).toHaveBeenCalledTimes(1);
    expect(mocks.fetchOwnHousehold).not.toHaveBeenCalled();
    const pulls = mocks.pullRecords.mock.calls.length;
    expect(pulls).toBeGreaterThan(0);

    controller.bindSyncLifecycle();
    browser.document.visibilityState = 'visible';
    browser.emitDocument('visibilitychange');
    await settle();
    expect(mocks.subscribeRecords).toHaveBeenCalledTimes(2);
    expect(mocks.pullRecords.mock.calls.length).toBeGreaterThan(pulls);

    const mid = mocks.pullRecords.mock.calls.length;
    browser.emitWindow('focus');
    await settle();
    expect(mocks.subscribeRecords).toHaveBeenCalledTimes(2);
    expect(mocks.pullRecords.mock.calls.length).toBe(mid);

    browser.emitWindow('online');
    await settle();
    expect(mocks.pullRecords.mock.calls.length).toBeGreaterThan(mid);
  });
});
