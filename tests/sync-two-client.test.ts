import { describe, expect, it } from 'vitest';
import { coupleKeyFromPassphrase } from '../src/sync/crypto';
import { runSyncCycle } from '../src/sync/engine';
import type { CipherRecord, SyncTransport, Tombstone } from '../src/sync/types';
import type { Account, Category, Entry } from '../src/types';

const iterations = 1_000;

class Hub {
  members = new Set<string>();
  rows = new Map<string, CipherRecord>();

  transport(userId: string, failPush?: () => boolean): SyncTransport {
    const gate = () => {
      if (!this.members.has(userId)) throw new Error('rls');
    };
    return {
      pullRecords: async () => {
        gate();
        return [...this.rows.values()].map((row) => ({ ...row }));
      },
      pushRecords: async (records) => {
        gate();
        if (failPush?.()) throw new Error('offline');
        for (const record of records) {
          if (record.authorId !== userId) throw new Error('rls author');
          const key = `${record.kind}:${record.id}`;
          const prev = this.rows.get(key);
          const incomingDeleted = record.deletedAt != null;
          const prevDeleted = prev?.deletedAt != null;
          if (
            !prev ||
            record.updatedAt > prev.updatedAt ||
            (record.updatedAt === prev.updatedAt && incomingDeleted && !prevDeleted)
          ) {
            this.rows.set(key, { ...record });
          }
        }
      },
    };
  }
}

function alcohol(): Category {
  return {
    id: 'cat_alcohol',
    name: 'お酒',
    icon: '🍺',
    color: '#F4A261',
    secret: false,
    builtin: 'alcohol',
    sort: 10,
    sharing: 'shared',
    updatedAt: 1_000,
    fields: [
      { id: 'name', label: 'お酒の名前', type: 'text' },
      { id: 'memo', label: 'メモ', type: 'text' },
    ],
  };
}

function night(): Category {
  return {
    id: 'cat_night',
    name: '夜の記録',
    icon: '🌙',
    color: '#7C6A9A',
    secret: true,
    builtin: 'night',
    sort: 40,
    sharing: 'private',
    updatedAt: 1_000,
    fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
  };
}

describe('two clients', () => {
  it('syncs shared records both ways and leaves private ones on the device', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const couple = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const hub = new Hub();
    hub.members.add('user-a');
    hub.members.add('user-b');

    const aEntry: Entry = {
      id: 'drink1',
      categoryId: 'cat_alcohol',
      createdAt: 1_000,
      updatedAt: 1_000,
      pinned: false,
      authorId: 'user-a',
      authorName: 'たろう',
      values: { name: 'ハイボール', memo: '家' },
    };
    const secret: Entry = {
      id: 'night1',
      categoryId: 'cat_night',
      createdAt: 1_000,
      updatedAt: 1_000,
      pinned: false,
      values: { memo: 'ひみつメモXYZ' },
    };

    const first = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [alcohol(), night()],
      entries: [aEntry, secret],
      tombstones: [],
    });
    expect(first.pushFailed).toBe(false);
    expect(first.pushed).toBe(2);
    const blob = JSON.stringify([...hub.rows.values()]);
    expect(blob).not.toContain('ハイボール');
    expect(blob).not.toContain('ひみつメモXYZ');
    expect(blob).not.toContain('夜の記録');
    expect(blob).not.toContain('お酒');
    expect(blob).not.toContain('たろう');
    expect([...hub.rows.keys()].some((key) => key.includes('night'))).toBe(false);

    await expect(runSyncCycle({
      transport: hub.transport('outsider'),
      key: couple.key,
      selfId: 'outsider',
      categories: [],
      entries: [],
      tombstones: [],
    })).rejects.toThrow(/rls/);
    expect(hub.rows.size).toBe(2);

    const wrong = await coupleKeyFromPassphrase('ぜんぜんちがう言葉', salt, iterations);
    await expect(runSyncCycle({
      transport: hub.transport('user-b'),
      key: wrong.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      tombstones: [],
    })).rejects.toThrow(/合言葉/);
    expect(hub.rows.size).toBe(2);
    wrong.raw.fill(0);

    const pulled = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      tombstones: [],
    });
    expect(pulled.categories.map((item) => item.name)).toEqual(['お酒']);
    expect(pulled.entries).toHaveLength(1);
    expect(pulled.entries[0]?.values.name).toBe('ハイボール');
    expect(pulled.entries[0]?.authorName).toBe('たろう');
    expect(pulled.pushed).toBe(0);

    const edited = pulled.entries[0]!;
    edited.values = { ...edited.values, name: 'レモンサワー' };
    edited.updatedAt = 2_000;
    const fromB = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: pulled.categories,
      entries: [edited],
      tombstones: [],
    });
    expect(fromB.pushed).toBe(1);

    const back = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [alcohol(), night()],
      entries: [aEntry, secret],
      tombstones: [],
    });
    const shared = back.entries.find((item) => item.id === 'drink1');
    expect(shared?.values.name).toBe('レモンサワー');
    expect(shared?.authorName).toBe('たろう');
    expect(back.entries.some((item) => item.id === 'night1')).toBe(true);

    const stale = hub.transport('user-a');
    const before = hub.rows.get('entry:drink1')!;
    await stale.pushRecords([{ ...before, updatedAt: 1_500, ct: 'stale-ciphertext-aaaa', iv: before.iv, authorId: 'user-a' }]);
    expect(hub.rows.get('entry:drink1')?.updatedAt).toBe(2_000);
    expect(hub.rows.get('entry:drink1')?.ct).not.toBe('stale-ciphertext-aaaa');

    const tombstones: Tombstone[] = [{ kind: 'entry', id: 'drink1', categoryId: 'cat_alcohol', updatedAt: 3_000 }];
    let offline = true;
    const failed = await runSyncCycle({
      transport: hub.transport('user-a', () => offline),
      key: couple.key,
      selfId: 'user-a',
      categories: back.categories,
      entries: back.entries.filter((item) => item.id !== 'drink1'),
      tombstones,
    });
    expect(failed.pushFailed).toBe(true);
    expect(failed.tombstones.map((item) => item.id)).toContain('drink1');
    expect(hub.rows.get('entry:drink1')?.deletedAt).toBeNull();

    offline = false;
    const sent = await runSyncCycle({
      transport: hub.transport('user-a', () => offline),
      key: couple.key,
      selfId: 'user-a',
      categories: failed.categories,
      entries: failed.entries,
      tombstones: failed.tombstones,
    });
    expect(sent.pushFailed).toBe(false);
    expect(sent.tombstones).toEqual([]);
    expect(hub.rows.get('entry:drink1')?.deletedAt).toBe(3_000);

    const afterDelete = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: fromB.categories,
      entries: fromB.entries,
      tombstones: [],
    });
    expect(afterDelete.entries.find((item) => item.id === 'drink1')).toBeUndefined();
    expect(JSON.stringify([...hub.rows.values()])).not.toContain('ひみつメモXYZ');
    couple.raw.fill(0);
  });

  it('syncs default-shared categories both ways for two devices on the same account', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const couple = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const hub = new Hub();
    hub.members.add('user-a');
    const shared = alcohol();
    delete shared.sharing;
    const onFirst: Entry = {
      id: 'drink-a',
      categoryId: 'cat_alcohol',
      createdAt: 1_000,
      updatedAt: 1_000,
      pinned: false,
      authorId: 'user-a',
      authorName: 'たろう',
      values: { name: 'ハイボール' },
    };
    const onSecond: Entry = {
      id: 'drink-b',
      categoryId: 'cat_alcohol',
      createdAt: 2_000,
      updatedAt: 2_000,
      pinned: false,
      authorId: 'user-a',
      authorName: 'たろう',
      values: { name: 'レモンサワー' },
    };
    const journal: Category = {
      id: 'cat_journal',
      name: '日記',
      icon: '📝',
      color: '#E07A5F',
      secret: false,
      sort: 50,
      sharing: 'private',
      updatedAt: 3_000,
      fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
    };
    const secret: Entry = {
      id: 'journal1',
      categoryId: 'cat_journal',
      createdAt: 3_000,
      updatedAt: 3_000,
      pinned: false,
      values: { memo: 'ひみつ日記' },
    };

    const pushed = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [shared],
      entries: [onFirst],
      tombstones: [],
    });
    expect(pushed.pushFailed).toBe(false);
    expect(pushed.categories[0]?.sharing).toBe('shared');
    expect([...hub.rows.keys()].sort()).toEqual(['category:cat_alcohol', 'entry:drink-a']);

    const second = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [{ ...shared, updatedAt: 500 }, journal],
      entries: [onSecond, secret],
      tombstones: [],
    });
    expect(second.entries.map((item) => item.id).sort()).toEqual(['drink-a', 'drink-b', 'journal1']);
    expect(second.categories.map((item) => item.id).sort()).toEqual(['cat_alcohol', 'cat_journal']);
    expect(second.entries.find((item) => item.id === 'drink-a')?.values.name).toBe('ハイボール');
    const blob = JSON.stringify([...hub.rows.values()]);
    expect(blob).not.toContain('ひみつ日記');
    expect(blob).not.toContain('日記');
    expect([...hub.rows.keys()].some((key) => key.includes('journal'))).toBe(false);

    const edited = second.entries.find((item) => item.id === 'drink-a')!;
    edited.values = { name: '焼酎' };
    edited.updatedAt = 4_000;
    await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: second.categories,
      entries: second.entries,
      tombstones: [],
    });

    const back = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [shared],
      entries: [onFirst],
      tombstones: [],
    });
    expect(back.entries.find((item) => item.id === 'drink-a')?.values.name).toBe('焼酎');
    expect(back.entries.find((item) => item.id === 'drink-b')?.values.name).toBe('レモンサワー');
    expect(back.categories.some((item) => item.id === 'cat_journal')).toBe(false);
    expect(JSON.stringify([...hub.rows.values()])).not.toContain('ひみつ日記');
    couple.raw.fill(0);
  });

  it('resolves a conflict by the later edit', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const couple = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const hub = new Hub();
    hub.members.add('user-a');
    hub.members.add('user-b');
    const base = entryBase();
    await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [alcohol()],
      entries: [base],
      tombstones: [],
    });
    const onB = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      tombstones: [],
    });
    const aEdit = { ...base, updatedAt: 4_000, values: { name: 'Aの記録' } };
    const bEdit = { ...onB.entries[0]!, updatedAt: 5_000, values: { name: 'Bの記録' }, authorId: 'user-a', authorName: 'たろう' };
    await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [alcohol()],
      entries: [aEdit],
      tombstones: [],
    });
    const bWon = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: onB.categories,
      entries: [bEdit],
      tombstones: [],
    });
    expect(bWon.entries[0]?.values.name).toBe('Bの記録');
    const seenByA = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [alcohol()],
      entries: [aEdit],
      tombstones: [],
    });
    expect(seenByA.entries[0]?.values.name).toBe('Bの記録');
    expect(seenByA.entries[0]?.authorName).toBe('たろう');
    couple.raw.fill(0);
  });

  it('syncs a shared login, skips a private one, and drops it after delete', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const couple = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, iterations);
    const hub = new Hub();
    hub.members.add('user-a');
    hub.members.add('user-b');
    const shared = vaultAccount({ shared: true });
    const localOnly = vaultAccount({ id: 'acct_bank', service: '銀行', userId: '00998877', password: 'Bank#Key88', shared: false });

    const pushed = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [],
      entries: [],
      accounts: [shared, localOnly],
      tombstones: [],
    });
    expect(pushed.pushed).toBe(1);
    expect([...hub.rows.keys()]).toEqual(['account:acct_stream']);
    const blob = JSON.stringify([...hub.rows.values()]);
    expect(blob).not.toContain('Secret@Pass9');
    expect(blob).not.toContain('Bank#Key88');
    expect(blob).not.toContain('配信サービス');
    expect(blob).not.toContain('stream@example.com');

    const pulled = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      accounts: [],
      tombstones: [],
    });
    expect(pulled.accounts).toHaveLength(1);
    expect(pulled.accounts[0]?.password).toBe('Secret@Pass9');
    expect(pulled.accounts[0]?.shared).toBe(true);
    expect(pulled.accounts.some((item) => item.id === 'acct_bank')).toBe(false);

    const edited = { ...pulled.accounts[0]!, password: 'Next@Pass1', updatedAt: 2_000, shared: true };
    await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      accounts: [edited],
      tombstones: [],
    });
    const seen = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [],
      entries: [],
      accounts: [shared, localOnly],
      tombstones: [],
    });
    expect(seen.accounts.find((item) => item.id === 'acct_stream')?.password).toBe('Next@Pass1');
    expect(seen.accounts.find((item) => item.id === 'acct_bank')?.password).toBe('Bank#Key88');

    const unshared = await runSyncCycle({
      transport: hub.transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [],
      entries: [],
      accounts: [{ ...seen.accounts.find((item) => item.id === 'acct_stream')!, shared: false, updatedAt: 3_000 }, localOnly],
      tombstones: [{ kind: 'account', id: 'acct_stream', categoryId: null, updatedAt: 3_000 }],
    });
    expect(unshared.accounts.find((item) => item.id === 'acct_stream')?.shared).toBe(false);
    expect(hub.rows.get('account:acct_stream')?.deletedAt).toBe(3_000);
    expect(JSON.stringify([...hub.rows.values()])).not.toContain('Next@Pass1');

    const partner = await runSyncCycle({
      transport: hub.transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      accounts: [edited],
      tombstones: [],
    });
    expect(partner.accounts.find((item) => item.id === 'acct_stream')).toBeUndefined();
    expect(partner.deleteAccountIds).toEqual(['acct_stream']);
    couple.raw.fill(0);
  });
});

function vaultAccount(partial: Partial<Account> = {}): Account {
  return {
    id: 'acct_stream',
    service: '配信サービス',
    userId: 'stream@example.com',
    password: 'Secret@Pass9',
    url: 'https://watch.example/login',
    note: '視聴メモABC',
    createdAt: 1_000,
    updatedAt: 1_000,
    shared: true,
    ...partial,
  };
}

function entryBase(): Entry {
  return {
    id: 'drink1',
    categoryId: 'cat_alcohol',
    createdAt: 1_000,
    updatedAt: 1_000,
    pinned: false,
    authorId: 'user-a',
    authorName: 'たろう',
    values: { name: 'ハイボール' },
  };
}
