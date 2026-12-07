import { describe, expect, it } from 'vitest';
import { KDF_ITERATIONS, importAesKey } from '../src/crypto';
import { coupleKeyFromPassphrase, keyCheckMatches, openSyncPayload, sealKeyCheck, sealSyncPayload, unwrapRawKey, wrapRawKey } from '../src/sync/crypto';
import type { Category, Entry } from '../src/types';

const iterations = 1_000;

function drinkCategory(): Category {
  return {
    id: 'cat_alcohol',
    name: 'お酒',
    icon: '🍺',
    color: '#F4A261',
    secret: false,
    builtin: 'alcohol',
    sort: 10,
    sharing: 'shared',
    updatedAt: 10,
    fields: [{ id: 'name', label: 'お酒の名前', type: 'text' }],
  };
}

describe('couple passphrase', () => {
  it('derives the same key and refuses a different passphrase', async () => {
    expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(100_000);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const first = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const second = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const sealed = await sealSyncPayload({ v: 1, kind: 'tombstone' }, first.key);
    const opened = await openSyncPayload(sealed.iv, sealed.ct, second.key);
    expect(opened.kind).toBe('tombstone');
    const wrong = await coupleKeyFromPassphrase('ちがう合言葉です', salt, iterations);
    const check = await sealKeyCheck(first.key);
    expect(await keyCheckMatches(check.iv, check.ct, second.key)).toBe(true);
    expect(await keyCheckMatches(check.iv, check.ct, wrong.key)).toBe(false);
    await expect(openSyncPayload(sealed.iv, sealed.ct, wrong.key)).rejects.toThrow();
    first.raw.fill(0);
    second.raw.fill(0);
    wrong.raw.fill(0);
  });

  it('keeps names and memos out of the ciphertext', async () => {
    const { key, raw } = await coupleKeyFromPassphrase('ふたりの合言葉です', crypto.getRandomValues(new Uint8Array(16)), iterations);
    const entry: Entry = {
      id: 'e1',
      categoryId: 'cat_alcohol',
      createdAt: 20,
      updatedAt: 20,
      pinned: false,
      authorId: 'user-a',
      authorName: 'たろう',
      values: { name: 'ハイボール', memo: 'ひみつメモXYZ' },
    };
    const sealed = await sealSyncPayload({ v: 1, kind: 'entry', entry }, key);
    const categorySealed = await sealSyncPayload({ v: 1, kind: 'category', category: drinkCategory() }, key);
    const blob = JSON.stringify({ sealed, categorySealed });
    expect(blob).not.toContain('ハイボール');
    expect(blob).not.toContain('ひみつメモXYZ');
    expect(blob).not.toContain('お酒');
    expect(blob).not.toContain('たろう');
    const opened = await openSyncPayload(sealed.iv, sealed.ct, key);
    expect(opened.kind).toBe('entry');
    if (opened.kind === 'entry') expect(opened.entry.values.memo).toBe('ひみつメモXYZ');
    raw.fill(0);
  });

  it('wraps the couple key with the PIN key', async () => {
    const pinKey = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const { key, raw } = await coupleKeyFromPassphrase('ふたりの合言葉です', crypto.getRandomValues(new Uint8Array(16)), iterations);
    const wrapped = await wrapRawKey(raw, pinKey);
    expect(JSON.stringify(wrapped)).not.toContain('合言葉');
    const restored = await unwrapRawKey(wrapped.iv, wrapped.ct, pinKey);
    const sealed = await sealSyncPayload({ v: 1, kind: 'tombstone' }, key);
    const opened = await openSyncPayload(sealed.iv, sealed.ct, restored);
    expect(opened.kind).toBe('tombstone');
    const otherPin = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    await expect(unwrapRawKey(wrapped.iv, wrapped.ct, otherPin)).rejects.toThrow();
    raw.fill(0);
  });
});
