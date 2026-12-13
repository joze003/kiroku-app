import { describe, expect, it } from 'vitest';
import { openBackup } from '../src/backup';
import { sealWithPassphrase, importAesKey } from '../src/crypto';
import { BUILTINS, isSharedCategory, resolveCategorySharing } from '../src/model';
import { privateLocalCategories } from '../src/state';
import type { BackupPlain, Category } from '../src/types';
import { categoryToStored, decryptCategory, encryptCategory } from '../src/vault';

function alcohol(): Category {
  return structuredClone(BUILTINS.find((category) => category.id === 'cat_alcohol')!);
}

function night(): Category {
  return structuredClone(BUILTINS.find((category) => category.builtin === 'night')!);
}

describe('category sharing defaults', () => {
  it('treats a missing sharing field as shared and keeps an explicit private choice', () => {
    expect(isSharedCategory(undefined)).toBe(false);
    expect(isSharedCategory({ sharing: undefined })).toBe(true);
    expect(resolveCategorySharing({ sharing: 'shared' })).toBe('shared');
    expect(resolveCategorySharing({ sharing: 'private', id: 'cat_diary', updatedAt: 10 })).toBe('private');
    expect(BUILTINS.filter((category) => category.id !== 'cat_accounts').every((category) => category.sharing === 'shared')).toBe(true);
    expect(BUILTINS.find((category) => category.id === 'cat_accounts')?.sharing).toBe('private');
  });

  it('stores new and untouched seeded categories as shared, and keeps a saved 自分だけ', async () => {
    const fresh = alcohol();
    delete fresh.sharing;
    expect(categoryToStored(fresh).sharing).toBe('shared');
    expect(categoryToStored({ ...alcohol(), sharing: 'private', updatedAt: 0 }).sharing).toBe('shared');
    const chosen = categoryToStored({ ...alcohol(), sharing: 'private', updatedAt: 40 });
    expect(chosen.sharing).toBe('private');
    expect((await decryptCategory(chosen, null)).sharing).toBe('private');

    const disk = categoryToStored(alcohol());
    disk.sharing = 'private';
    disk.updatedAt = 0;
    expect((await decryptCategory(disk, null)).sharing).toBe('shared');
    delete disk.sharing;
    expect((await decryptCategory(disk, null)).sharing).toBe('shared');
  });

  it('promotes a secret seeded category that the old default stored as private', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const kept = await encryptCategory({ ...night(), sharing: 'private', updatedAt: 50 }, key);
    expect(kept.sharing).toBe('private');
    expect((await decryptCategory(kept, key)).sharing).toBe('private');
    expect(JSON.stringify(kept)).not.toContain('夜の記録');

    const legacy = await encryptCategory({ ...night(), sharing: 'private', updatedAt: 50 }, key);
    legacy.sharing = 'private';
    legacy.updatedAt = 0;
    const opened = await decryptCategory(legacy, key);
    expect(opened.sharing).toBe('shared');
    expect(opened.name).toBe('夜の記録');
    expect(opened.builtin).toBe('night');
  });

  it('keeps a custom seal and color in plain and encrypted category storage', async () => {
    const category = { ...alcohol(), stamp: '麦', color: '#C084FC' };
    const plain = categoryToStored(category);
    expect(plain.stamp).toBe('麦');
    expect((await decryptCategory(plain, null)).stamp).toBe('麦');

    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const encrypted = await encryptCategory({ ...category, secret: true }, key);
    const opened = await decryptCategory(encrypted, key);
    expect(opened.stamp).toBe('麦');
    expect(opened.color).toBe('#C084FC');
  });

  it('restores an old backup of untouched seeds as shared and keeps an explicit private category', async () => {
    const file: BackupPlain = {
      magic: 'hibi-note',
      v: 1,
      exportedAt: 1,
      prefs: { idleMs: 60_000, hideLockMs: 0 },
      categories: [
        { ...alcohol(), sharing: 'private', updatedAt: 0 },
        {
          id: 'cat_diary',
          name: '日記',
          icon: '📝',
          color: '#E07A5F',
          secret: false,
          sort: 20,
          fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
          sharing: 'private',
          updatedAt: 40,
        },
        {
          id: 'cat_trip',
          name: '旅行',
          icon: '✈️',
          color: '#81B29A',
          secret: false,
          sort: 30,
          fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
        },
      ],
      entries: [],
    };
    const sealed = await sealWithPassphrase(file, 'backup-phrase', 1_000);
    const opened = await openBackup(sealed, 'backup-phrase');
    expect(opened.categories.find((category) => category.id === 'cat_alcohol')?.sharing).toBe('shared');
    expect(opened.categories.find((category) => category.id === 'cat_diary')?.sharing).toBe('private');
    expect(opened.categories.find((category) => category.id === 'cat_trip')?.sharing).toBe('shared');
  });
});

describe('one-tap sharing list', () => {
  it('lists non-secret categories that are still private, and leaves the rest alone', () => {
    const note = (patch: Partial<Category>): Category => ({
      id: 'cat_note',
      name: '記',
      icon: '記',
      color: '#C4B7A6',
      secret: false,
      sort: 1,
      fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
      sharing: 'private',
      ...patch,
    });
    const listed = privateLocalCategories([
      note({}),
      note({ id: 'cat_night', name: '夜', secret: true }),
      note({ id: 'cat_open', name: '日記', sharing: 'shared' }),
      note({ id: 'cat_unset', name: '食事', sharing: undefined }),
    ]);
    expect(listed.map((category) => category.name)).toEqual(['記']);
  });
});
