import { describe, expect, it } from 'vitest';
import { openBackup, sealBackup } from '../src/backup';
import { BackupFormatError, KDF_ITERATIONS, PassphraseError, b64ToBytes, bufToB64, importAesKey, pinMaterial, timingSafeEqual } from '../src/crypto';
import { BUILTINS } from '../src/model';
import type { BackupPlain, Entry } from '../src/types';
import { decryptCategory, decryptEntry, encryptCategory, encryptEntry } from '../src/vault';

describe('pin material', () => {
  it('uses a slow KDF and a stable verifier', async () => {
    expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(100_000);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const first = await pinMaterial('135790', salt, 1_000);
    const second = await pinMaterial('135790', salt, 1_000);
    expect(first.verifierB64).toBe(second.verifierB64);
    expect(timingSafeEqual(b64ToBytes(first.verifierB64), b64ToBytes(second.verifierB64))).toBe(true);
    const wrong = await pinMaterial('135791', salt, 1_000);
    expect(wrong.verifierB64).not.toBe(first.verifierB64);
    expect(bufToB64(salt)).toBe(bufToB64(b64ToBytes(bufToB64(salt))));
  });
});

describe('secret records', () => {
  it('encrypts category names and entry memos so they are absent from stored JSON', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const night = structuredClone(BUILTINS.find((category) => category.builtin === 'night')!);
    const storedCategory = await encryptCategory(night, key);
    expect(storedCategory.secret).toBe(true);
    expect(storedCategory.name).toBeUndefined();
    expect(JSON.stringify(storedCategory)).not.toContain('夜の記録');
    const opened = await decryptCategory(storedCategory, key);
    expect(opened.name).toBe('夜の記録');
    expect(opened.builtin).toBe('night');

    const entry: Entry = {
      id: 'e1',
      categoryId: night.id,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      pinned: false,
      values: { count: 2, memo: 'ひみつメモXYZ' },
    };
    const storedEntry = await encryptEntry(entry, key);
    expect(storedEntry.createdAt).toBe(0);
    expect(storedEntry.values).toBeUndefined();
    expect(JSON.stringify(storedEntry)).not.toContain('ひみつメモXYZ');
    const plain = await decryptEntry(storedEntry, key);
    expect(plain.values.memo).toBe('ひみつメモXYZ');
    expect(plain.createdAt).toBe(entry.createdAt);
    await expect(decryptEntry(storedEntry, await importAesKey(crypto.getRandomValues(new Uint8Array(32))))).rejects.toThrow();
  });
});

describe('backup round trip', () => {
  it('seals the whole notebook and refuses the wrong passphrase', async () => {
    const data: BackupPlain = {
      magic: 'hibi-note',
      v: 1,
      exportedAt: 10,
      prefs: { idleMs: 60_000, hideLockMs: 0 },
      categories: structuredClone(BUILTINS),
      entries: [
        {
          id: 'drink1',
          categoryId: 'cat_alcohol',
          createdAt: 20,
          updatedAt: 20,
          pinned: false,
          values: { name: 'ハイボール', amount: 1 },
        },
        {
          id: 'night1',
          categoryId: 'cat_night',
          createdAt: 30,
          updatedAt: 30,
          pinned: true,
          values: { memo: 'ひみつメモXYZ', count: 1 },
        },
      ],
    };
    const sealed = await sealBackup(data, 'backup-phrase', 1_000);
    expect(sealed).not.toContain('ハイボール');
    expect(sealed).not.toContain('ひみつメモXYZ');
    expect(sealed).not.toContain('夜の記録');
    const opened = await openBackup(sealed, 'backup-phrase');
    expect(opened.categories.map((category) => category.name)).toContain('夜の記録');
    expect(opened.entries.find((entry) => entry.id === 'night1')?.values.memo).toBe('ひみつメモXYZ');
    expect(opened.entries.find((entry) => entry.id === 'drink1')?.values.name).toBe('ハイボール');
    await expect(openBackup(sealed, 'wrong-passphrase')).rejects.toBeInstanceOf(PassphraseError);
    const tampered = await sealBackup({ hello: 'no' }, 'backup-phrase', 1_000);
    await expect(openBackup(tampered, 'backup-phrase')).rejects.toBeInstanceOf(BackupFormatError);
  });
});
