import { describe, expect, it } from 'vitest';
import { bufToB64, decryptJson, encryptJson, importAesKey, pinMaterial } from '../src/crypto';
import { BUILTINS } from '../src/model';
import { createDeviceKey, deviceKeyFromB64, isLegacyPinSettings, isOpenSettings, migrateVault } from '../src/open-vault';
import { wrapRawKey } from '../src/sync/crypto';
import type { Account, Entry, Settings } from '../src/types';
import { categoryToStored, decryptAccount, decryptCategory, decryptEntry, encryptAccount, encryptCategory, encryptEntry, entryToStored } from '../src/vault';

async function legacyPin(pin: string): Promise<{ settings: Settings; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const material = await pinMaterial(pin, salt, 1_000);
  return {
    key: material.key,
    settings: {
      v: 1,
      saltB64: bufToB64(salt),
      verifierB64: material.verifierB64,
      iterations: 1_000,
      idleMs: 30_000,
      hideLockMs: 0,
      seeded: true,
    },
  };
}

describe('open vault', () => {
  it('treats a device key as open and a verifier without one as a legacy PIN', async () => {
    const legacy = await legacyPin('135790');
    expect(isLegacyPinSettings(legacy.settings)).toBe(true);
    expect(isOpenSettings(legacy.settings)).toBe(false);

    const created = await createDeviceKey();
    const open: Settings = { ...legacy.settings, localKeyB64: created.localKeyB64 };
    expect(isOpenSettings(open)).toBe(true);
    expect(isLegacyPinSettings(open)).toBe(false);

    const account: Account = {
      id: 'acct',
      service: '配信サービス',
      userId: 'stream@example.com',
      password: 'Secret@Pass9',
      url: 'https://watch.example',
      note: '視聴メモABC',
      createdAt: 1,
      updatedAt: 1,
    };
    const stored = await encryptAccount(account, created.key);
    expect(JSON.stringify(stored)).not.toContain('Secret@Pass9');
    const again = await deviceKeyFromB64(created.localKeyB64);
    expect((await decryptAccount(stored, again)).password).toBe('Secret@Pass9');
  });

  it('moves PIN-sealed records and the couple key onto a device key', async () => {
    const pin = await legacyPin('135790');
    const night = structuredClone(BUILTINS.find((category) => category.builtin === 'night')!);
    const alcohol = structuredClone(BUILTINS.find((category) => category.id === 'cat_alcohol')!);
    const nightEntry: Entry = {
      id: 'night1',
      categoryId: night.id,
      createdAt: 30,
      updatedAt: 30,
      pinned: true,
      values: { memo: 'ひみつメモXYZ', count: 1 },
    };
    const drink: Entry = {
      id: 'drink1',
      categoryId: alcohol.id,
      createdAt: 20,
      updatedAt: 20,
      pinned: false,
      values: { name: 'ハイボール', amount: 1 },
    };
    const account: Account = {
      id: 'acct',
      service: '配信サービス',
      userId: 'stream@example.com',
      password: 'Secret@Pass9',
      url: '',
      note: '',
      createdAt: 4,
      updatedAt: 4,
      shared: true,
    };
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const couple = await importAesKey(raw.slice());
    const probe = await encryptJson({ note: 'ふたりの記録' }, couple);
    const wrapped = await wrapRawKey(raw, pin.key);

    const migrated = await migrateVault({
      pin: '135790',
      settings: pin.settings,
      categories: [await encryptCategory(night, pin.key), categoryToStored(alcohol)],
      entries: [await encryptEntry(nightEntry, pin.key), entryToStored(drink)],
      accounts: [await encryptAccount(account, pin.key)],
      wrapped,
    });
    expect(migrated).not.toBe('bad');
    if (migrated === 'bad') return;

    expect(migrated.touchSync).toBe(true);
    expect(migrated.settings.localKeyB64).toBeTruthy();
    expect(migrated.settings.saltB64).toBeUndefined();
    expect(migrated.settings.verifierB64).toBeUndefined();
    expect(migrated.settings.idleMs).toBe(30_000);
    expect(isOpenSettings(migrated.settings)).toBe(true);
    expect(isLegacyPinSettings(migrated.settings)).toBe(false);

    const storedNight = migrated.categories.find((category) => category.id === night.id);
    const storedAlcohol = migrated.categories.find((category) => category.id === alcohol.id);
    expect(storedNight?.secret).toBe(true);
    expect(JSON.stringify(storedNight)).not.toContain('夜の記録');
    expect(JSON.stringify(migrated.entries)).not.toContain('ひみつメモXYZ');
    expect(JSON.stringify(migrated.accounts)).not.toContain('Secret@Pass9');
    expect(storedAlcohol?.name).toBe('お酒');
    expect((await decryptCategory(storedNight!, migrated.key)).name).toBe('夜の記録');
    expect((await decryptEntry(migrated.entries.find((entry) => entry.id === 'night1')!, migrated.key)).values.memo).toBe('ひみつメモXYZ');
    expect(migrated.entries.find((entry) => entry.id === 'drink1')?.values?.name).toBe('ハイボール');
    expect((await decryptAccount(migrated.accounts[0]!, migrated.key)).password).toBe('Secret@Pass9');
    expect((await decryptAccount(migrated.accounts[0]!, migrated.key)).shared).toBe(true);

    expect(migrated.wrapped).toBeTruthy();
    const opened = await decryptJson<string>(migrated.wrapped!.iv, migrated.wrapped!.ct, migrated.key);
    expect(opened).toBe(bufToB64(raw));
    const restoredCouple = await importAesKey(new Uint8Array(raw));
    expect(await decryptJson(probe.iv, probe.ct, restoredCouple)).toEqual({ note: 'ふたりの記録' });

    expect(await migrateVault({ pin: '135791', settings: pin.settings, categories: [], entries: [], accounts: [], wrapped: null })).toBe('bad');
  });
});
