import { b64ToBytes, bufToB64, decryptJson, encryptJson, importAesKey, pinMaterial, timingSafeEqual } from './crypto';
import type { Account, Category, Entry, Settings, StoredAccount, StoredCategory, StoredEntry } from './types';
import { decryptAccount, decryptCategory, decryptEntry, materialize, sealAccounts } from './vault';

/** A notebook that opens without a PIN. The key lives in IndexedDB; the phone lock guards the device. */
export function isOpenSettings(settings: Settings): boolean {
  return typeof settings.localKeyB64 === 'string' && settings.localKeyB64.length > 0;
}

/** Records sealed with the old PIN. `localKeyB64` wins when both are present, so a finished migration never asks again. */
export function isLegacyPinSettings(settings: Settings): boolean {
  if (isOpenSettings(settings)) return false;
  return (
    typeof settings.saltB64 === 'string' &&
    settings.saltB64.length > 0 &&
    typeof settings.verifierB64 === 'string' &&
    settings.verifierB64.length > 0 &&
    typeof settings.iterations === 'number' &&
    Number.isFinite(settings.iterations) &&
    settings.iterations >= 1
  );
}

export async function createDeviceKey(): Promise<{ key: CryptoKey; localKeyB64: string }> {
  const bits = crypto.getRandomValues(new Uint8Array(32));
  const localKeyB64 = bufToB64(bits);
  try {
    return { key: await importAesKey(bits), localKeyB64 };
  } finally {
    bits.fill(0);
  }
}

export async function deviceKeyFromB64(localKeyB64: string): Promise<CryptoKey> {
  const bits = b64ToBytes(localKeyB64);
  try {
    if (bits.length !== 32) throw new Error('key');
    return await importAesKey(bits);
  } finally {
    bits.fill(0);
  }
}

export interface MigrateVaultInput {
  pin: string;
  settings: Settings;
  categories: StoredCategory[];
  entries: StoredEntry[];
  accounts: StoredAccount[];
  wrapped: { iv: string; ct: string } | null;
}

export interface MigrateVaultResult {
  settings: Settings;
  key: CryptoKey;
  categories: StoredCategory[];
  entries: StoredEntry[];
  accounts: StoredAccount[];
  wrapped: { iv: string; ct: string } | null;
  /** A couple key was wrapped with the PIN and must be saved again under the device key. */
  touchSync: boolean;
}

export async function migrateVault(input: MigrateVaultInput): Promise<MigrateVaultResult | 'bad'> {
  if (!isLegacyPinSettings(input.settings)) throw new Error('settings');
  if (!/^\d{4,8}$/.test(input.pin)) return 'bad';
  const saltB64 = input.settings.saltB64;
  const verifierB64 = input.settings.verifierB64;
  const iterations = input.settings.iterations;
  if (!saltB64 || !verifierB64 || typeof iterations !== 'number') return 'bad';
  const { key: pinKey, verifierB64: got } = await pinMaterial(input.pin, b64ToBytes(saltB64), iterations);
  if (!timingSafeEqual(b64ToBytes(verifierB64), b64ToBytes(got))) return 'bad';

  const categories: Category[] = [];
  for (const stored of input.categories) {
    categories.push(await decryptCategory(stored, stored.secret ? pinKey : null));
  }
  const entries: Entry[] = [];
  for (const stored of input.entries) {
    entries.push(await decryptEntry(stored, stored.secret ? pinKey : null));
  }
  const accounts: Account[] = [];
  for (const stored of input.accounts) accounts.push(await decryptAccount(stored, pinKey));

  const created = await createDeviceKey();
  const stored = await materialize(categories, entries, created.key);
  const sealed = await sealAccounts(accounts, created.key);

  let wrapped: { iv: string; ct: string } | null = null;
  const touchSync = input.wrapped !== null;
  if (input.wrapped) {
    const encoded = await decryptJson<string>(input.wrapped.iv, input.wrapped.ct, pinKey);
    if (typeof encoded !== 'string' || !encoded) throw new Error('wrap');
    wrapped = await encryptJson(encoded, created.key);
  }

  return {
    settings: {
      v: 1,
      localKeyB64: created.localKeyB64,
      idleMs: input.settings.idleMs,
      hideLockMs: input.settings.hideLockMs,
      seeded: input.settings.seeded,
    },
    key: created.key,
    categories: stored.categories,
    entries: stored.entries,
    accounts: sealed,
    wrapped,
    touchSync,
  };
}
