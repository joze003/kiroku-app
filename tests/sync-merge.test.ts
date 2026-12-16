import { describe, expect, it } from 'vitest';
import { mergeHousehold } from '../src/sync/merge';
import type { RemotePlain, Tombstone } from '../src/sync/types';
import type { Account, Category, Entry } from '../src/types';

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

  it('lets an undone delete beat the tombstone and the remote delete', () => {
    const tomb: Tombstone = { kind: 'entry', id: 'e1', categoryId: 'cat_alcohol', updatedAt: 400 };
    const restored = mergeHousehold({
      categories: [category()],
      entries: [entry({ updatedAt: 500, values: { name: 'もどした' } })],
      tombstones: [tomb],
      remote: [remoteEntry({}, 400, true)],
    });
    expect(restored.entries[0]?.values.name).toBe('もどした');
    expect(restored.tombstones.find((item) => item.id === 'e1')).toBeUndefined();
    expect(restored.deleteEntryIds).toEqual([]);
    expect(restored.push).toContainEqual({ op: 'upsert', kind: 'entry', id: 'e1', updatedAt: 500, categoryId: 'cat_alcohol' });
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

  it('shares a category when sharing was never set', () => {
    const local = category({ sharing: undefined });
    const merged = mergeHousehold({
      categories: [local],
      entries: [entry({ values: { name: '手元' } })],
      tombstones: [],
      remote: [remoteEntry({ values: { name: '相手' }, authorName: 'はなこ', authorId: 'b' }, 250)],
    });
    expect(merged.categories[0]?.sharing).toBe('shared');
    expect(merged.entries[0]?.values.name).toBe('相手');
    expect(merged.push).toEqual([{ op: 'upsert', kind: 'category', id: 'cat_alcohol', updatedAt: 100 }]);
  });

  it('promotes an untouched seeded category that was stored private, and still blocks an explicit 自分だけ', () => {
    const promoted = mergeHousehold({
      categories: [category({ sharing: 'private', builtin: 'alcohol', updatedAt: 0, name: 'お酒' })],
      entries: [entry({ updatedAt: 40, values: { name: '家のハイボール' } })],
      tombstones: [],
      remote: [remoteCategory({ name: '相手のお酒' }, 20)],
    });
    expect(promoted.categories[0]?.name).toBe('相手のお酒');
    expect(promoted.categories[0]?.sharing).toBe('shared');
    expect(promoted.entries[0]?.values.name).toBe('家のハイボール');
    expect(promoted.push).toEqual([{ op: 'upsert', kind: 'entry', id: 'e1', updatedAt: 40, categoryId: 'cat_alcohol' }]);

    const kept = mergeHousehold({
      categories: [category({ sharing: 'private', builtin: 'alcohol', updatedAt: 80, name: 'お酒' })],
      entries: [entry()],
      tombstones: [],
      remote: [remoteCategory({ name: '相手のお酒' }, 500), remoteEntry({ values: { name: '相手の一杯' } }, 500)],
    });
    expect(kept.categories[0]?.sharing).toBe('private');
    expect(kept.categories[0]?.name).toBe('お酒');
    expect(kept.entries).toHaveLength(1);
    expect(kept.push).toEqual([]);

    const custom = mergeHousehold({
      categories: [category({ id: 'cat_diary', name: '日記', sharing: 'private', updatedAt: 0, builtin: undefined })],
      entries: [],
      tombstones: [],
      remote: [],
    });
    expect(custom.categories[0]?.sharing).toBe('private');
    expect(custom.push).toEqual([]);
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

  it('pushes shared accounts, keeps private ones, and tombstones an unshare', () => {
    const shared = login({ shared: true, updatedAt: 100 });
    const mine = login({ id: 'acct_bank', service: '銀行', password: 'Bank#Key88', shared: false, updatedAt: 100 });
    const outbound = mergeHousehold({
      categories: [],
      entries: [],
      accounts: [shared, mine],
      tombstones: [],
      remote: [],
    });
    expect(outbound.push).toEqual([{ op: 'upsert', kind: 'account', id: 'acct_stream', updatedAt: 100 }]);
    expect(outbound.accounts).toHaveLength(2);

    const inbound = mergeHousehold({
      categories: [],
      entries: [],
      accounts: [],
      tombstones: [],
      remote: [remoteLogin(shared, 100)],
    });
    expect(inbound.accounts[0]?.password).toBe('Secret@Pass9');
    expect(inbound.accounts[0]?.shared).toBe(true);
    expect(inbound.upsertAccountIds).toEqual(['acct_stream']);

    const kept = mergeHousehold({
      categories: [],
      entries: [],
      accounts: [login({ shared: false, updatedAt: 50, password: 'Local@Only' })],
      tombstones: [],
      remote: [remoteLogin(login({ password: 'Remote@New', updatedAt: 300 }), 300)],
    });
    expect(kept.accounts[0]?.password).toBe('Local@Only');
    expect(kept.upsertAccountIds).toEqual([]);
    expect(kept.push).toEqual([]);

    const unshared = mergeHousehold({
      categories: [],
      entries: [],
      accounts: [login({ shared: false, updatedAt: 200 })],
      tombstones: [{ kind: 'account', id: 'acct_stream', categoryId: null, updatedAt: 200 }],
      remote: [remoteLogin(shared, 100)],
    });
    expect(unshared.accounts[0]?.shared).toBe(false);
    expect(unshared.deleteAccountIds).toEqual([]);
    expect(unshared.push).toEqual([{ op: 'delete', kind: 'account', id: 'acct_stream', updatedAt: 200, categoryId: null }]);

    const removed = mergeHousehold({
      categories: [],
      entries: [],
      accounts: [shared],
      tombstones: [],
      remote: [remoteLogin(shared, 200, true)],
    });
    expect(removed.accounts).toEqual([]);
    expect(removed.deleteAccountIds).toEqual(['acct_stream']);
  });
});

function login(partial: Partial<Account> = {}): Account {
  return {
    id: 'acct_stream',
    service: '配信サービス',
    userId: 'stream@example.com',
    password: 'Secret@Pass9',
    url: 'https://watch.example/login',
    note: '視聴メモABC',
    createdAt: 100,
    updatedAt: 100,
    shared: true,
    ...partial,
  };
}

function remoteLogin(body: Account, updatedAt: number, deleted = false): RemotePlain {
  return {
    id: body.id,
    kind: 'account',
    categoryId: null,
    updatedAt,
    deleted,
    authorId: 'server',
    account: deleted ? undefined : { ...body, updatedAt, shared: true },
  };
}
