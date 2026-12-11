import { describe, expect, it } from 'vitest';
import { mergeHousehold } from '../src/sync/merge';
import type { RemotePlain, Tombstone } from '../src/sync/types';
import type { Category, Entry } from '../src/types';

function category(partial: Partial<Category> = {}): Category {
  return {
    id: 'cat_alcohol',
    name: 'お酒',
    icon: '🍺',
    color: '#F4A261',
    secret: false,
    sort: 10,
    sharing: 'shared',
    updatedAt: 100,
    fields: [{ id: 'name', label: 'お酒の名前', type: 'text' }],
    ...partial,
  };
}

function entry(partial: Partial<Entry> = {}): Entry {
  return {
    id: 'e1',
    categoryId: 'cat_alcohol',
    createdAt: 100,
    updatedAt: 100,
    pinned: false,
    authorId: 'a',
    authorName: 'たろう',
    values: { name: 'ハイボール' },
    ...partial,
  };
}

function remoteEntry(partial: Partial<Entry>, updatedAt: number, deleted = false): RemotePlain {
  const body = entry({ ...partial, updatedAt });
  return {
    id: body.id,
    kind: 'entry',
    categoryId: body.categoryId,
    updatedAt,
    deleted,
    authorId: 'server',
    entry: deleted ? undefined : body,
  };
}

function remoteCategory(partial: Partial<Category>, updatedAt: number, deleted = false): RemotePlain {
  const body = category({ ...partial, updatedAt });
  return {
    id: body.id,
    kind: 'category',
    categoryId: null,
    updatedAt,
    deleted,
    authorId: 'server',
    category: deleted ? undefined : body,
  };
}

describe('sync merge', () => {
  it('lets the newer entry win and keeps the older local copy when it is newer', () => {
    const newerRemote = mergeHousehold({
      categories: [category()],
      entries: [entry({ values: { name: '古い' } })],
      tombstones: [],
      remote: [remoteCategory({}, 100), remoteEntry({ values: { name: '新しい' }, authorName: 'はなこ', authorId: 'b' }, 200)],
    });
    expect(newerRemote.entries[0]?.values.name).toBe('新しい');
    expect(newerRemote.entries[0]?.authorName).toBe('はなこ');
    expect(newerRemote.upsertEntryIds).toEqual(['e1']);
    expect(newerRemote.push).toEqual([]);

    const newerLocal = mergeHousehold({
      categories: [category()],
      entries: [entry({ updatedAt: 300, values: { name: '手元' }, authorName: 'たろう' })],
      tombstones: [],
      remote: [remoteCategory({}, 100), remoteEntry({ values: { name: '相手' }, authorName: 'はなこ', authorId: 'b' }, 200)],
    });
    expect(newerLocal.entries[0]?.values.name).toBe('手元');
    expect(newerLocal.entries[0]?.authorName).toBe('たろう');
    expect(newerLocal.push).toEqual([{ op: 'upsert', kind: 'entry', id: 'e1', updatedAt: 300, categoryId: 'cat_alcohol' }]);
  });

  it('treats equal timestamps as already in sync, and a delete beats an edit', () => {
    const same = mergeHousehold({
      categories: [category()],
      entries: [entry()],
      tombstones: [],
      remote: [remoteCategory({}, 100), remoteEntry({}, 100)],
    });
    expect(same.entries).toHaveLength(1);
    expect(same.push).toEqual([]);
    expect(same.upsertEntryIds).toEqual([]);

    const deleted = mergeHousehold({
      categories: [category()],
      entries: [entry()],
      tombstones: [],
      remote: [remoteCategory({}, 100), remoteEntry({}, 100, true)],
    });
    expect(deleted.entries).toEqual([]);
    expect(deleted.deleteEntryIds).toEqual(['e1']);
    expect(deleted.push).toEqual([]);
  });

  it('applies a newer soft delete and lets a newer local edit revive the entry', () => {
    const removed = mergeHousehold({
      categories: [category()],
      entries: [entry()],
      tombstones: [],
      remote: [remoteEntry({}, 180, true)],
    });
    expect(removed.entries).toEqual([]);

    const revived = mergeHousehold({
      categories: [category()],
      entries: [entry({ updatedAt: 220, values: { name: '残す' } })],
      tombstones: [],
      remote: [remoteEntry({}, 180, true)],
    });
    expect(revived.entries[0]?.values.name).toBe('残す');
    expect(revived.push.map((op) => op.op)).toEqual(['upsert', 'upsert']);
  });

  it('queues an offline delete until the server has the tombstone', () => {
    const tomb: Tombstone = { kind: 'entry', id: 'e1', categoryId: 'cat_alcohol', updatedAt: 400 };
    const pending = mergeHousehold({
      categories: [category()],
      entries: [],
      tombstones: [tomb],
      remote: [remoteEntry({}, 100)],
    });
    expect(pending.entries).toEqual([]);
    expect(pending.tombstones).toEqual([tomb]);
    expect(pending.push).toContainEqual({ op: 'delete', kind: 'entry', id: 'e1', updatedAt: 400, categoryId: 'cat_alcohol' });

    const acked = mergeHousehold({
      categories: [category()],
      entries: [],
      tombstones: [tomb],
      remote: [remoteEntry({}, 400, true)],
    });
    expect(acked.tombstones).toEqual([]);
    expect(acked.push.find((op) => op.op === 'delete')).toBeUndefined();
  });

  it('never uploads or applies a category marked 自分だけ', () => {
    const local = category({ sharing: 'private', name: 'お酒', updatedAt: 50 });
    const night = category({
      id: 'cat_night',
      name: '夜の記録',
      sharing: 'private',
      secret: true,
      updatedAt: 50,
    });
    const merged = mergeHousehold({
      categories: [local, night],
      entries: [
        entry({ values: { name: '家のハイボール' } }),
        entry({ id: 'night1', categoryId: 'cat_night', values: { memo: 'ひみつメモXYZ' } }),
      ],
      tombstones: [],
      remote: [
        remoteCategory({ name: '相手のお酒', updatedAt: 500 }, 500),
        remoteEntry({ values: { name: '相手の一杯' }, updatedAt: 500 }, 500),
      ],
    });
    expect(merged.categories.map((item) => item.name)).toEqual(['お酒', '夜の記録']);
    expect(merged.categories.every((item) => item.sharing === 'private')).toBe(true);
    expect(merged.entries.map((item) => item.id)).toEqual(['e1', 'night1']);
    expect(merged.push).toEqual([]);
    expect(merged.upsertEntryIds).toEqual([]);
  });

  it('adds a shared category the device has never seen', () => {
    const merged = mergeHousehold({
      categories: [],
      entries: [],
      tombstones: [],
      remote: [remoteCategory({ id: 'cat_new', name: '旅行', builtin: undefined }, 80), remoteEntry({ id: 'trip1', categoryId: 'cat_new', values: { name: '京都' } }, 90)],
    });
    expect(merged.categories.map((item) => item.name)).toEqual(['旅行']);
    expect(merged.categories[0]?.sharing).toBe('shared');
    expect(merged.entries[0]?.values.name).toBe('京都');
    expect(merged.push).toEqual([]);
  });

  it('removes a shared category from the partner when a newer tombstone arrives, and keeps it on the phone that made it private', () => {
    const partner = mergeHousehold({
      categories: [category({ updatedAt: 100 })],
      entries: [entry()],
      tombstones: [],
      remote: [remoteCategory({}, 300, true), remoteEntry({}, 300, true)],
    });
    expect(partner.categories).toEqual([]);
    expect(partner.entries).toEqual([]);
    expect(partner.deleteCategoryIds).toEqual(['cat_alcohol']);

    const mine = mergeHousehold({
      categories: [category({ sharing: 'private', updatedAt: 300 })],
      entries: [entry({ updatedAt: 120 })],
      tombstones: [
        { kind: 'category', id: 'cat_alcohol', categoryId: null, updatedAt: 300 },
        { kind: 'entry', id: 'e1', categoryId: 'cat_alcohol', updatedAt: 300 },
      ],
      remote: [remoteCategory({ updatedAt: 100 }, 100), remoteEntry({}, 120)],
    });
    expect(mine.categories[0]?.sharing).toBe('private');
    expect(mine.entries).toHaveLength(1);
    expect(mine.push.map((op) => op.op).sort()).toEqual(['delete', 'delete']);
  });

  it('keeps a newer entry when the category itself was deleted earlier', () => {
    const merged = mergeHousehold({
      categories: [category({ updatedAt: 100 })],
      entries: [entry({ id: 'old', updatedAt: 80 }), entry({ id: 'new', updatedAt: 250, values: { name: 'あとから' } })],
      tombstones: [],
      remote: [remoteCategory({}, 200, true)],
    });
    expect(merged.categories[0]?.sharing).toBe('shared');
    expect(merged.categories[0]?.updatedAt).toBe(250);
    expect(merged.entries.map((item) => item.id)).toEqual(['new']);
    expect(merged.deleteEntryIds).toEqual(['old']);
    expect(merged.push.some((op) => op.kind === 'category' && op.op === 'upsert')).toBe(true);
  });
});
