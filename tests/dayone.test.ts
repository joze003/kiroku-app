import { describe, expect, it } from 'vitest';
import { normalizeBackup } from '../src/backup';
import { importAesKey } from '../src/crypto';
import {
  DIARY_TITLE_PREFIX,
  DAYONE_SHORTCUT_NAME,
  dayOneDateStamp,
  dayOnePayload,
  dayOneSendPlan,
  dayOneShortcutUrl,
  isDayOneCategory,
  nextDiaryTitle,
  trailingTitleNumber,
} from '../src/dayone';
import { BUILTINS } from '../src/model';
import { parseHash } from '../src/router';
import { coupleKeyFromPassphrase } from '../src/sync/crypto';
import { runSyncCycle } from '../src/sync/engine';
import type { CipherRecord, SyncTransport } from '../src/sync/types';
import type { Category, Entry } from '../src/types';
import { decryptEntry, encryptEntry, entryToStored } from '../src/vault';
import { entryActionsHtml } from '../src/views/form';

const diary = BUILTINS.find((category) => category.builtin === 'dayone')!;

function entry(partial: Partial<Entry> & Pick<Entry, 'id' | 'updatedAt'>): Entry {
  return {
    categoryId: diary.id,
    createdAt: partial.updatedAt,
    pinned: false,
    values: {},
    ...partial,
  };
}

describe('diary category', () => {
  it('is 日記 with 題名, 日時, and 内容', () => {
    expect(diary.name).toBe('日記');
    expect(diary.stamp).toBe('日');
    expect(diary.secret).toBe(false);
    expect(diary.fields.map((field) => field.label)).toEqual(['題名', '日時', '内容']);
    expect(diary.fields.some((field) => field.label.includes('誰') || field.label.includes('だれ'))).toBe(false);
    expect(isDayOneCategory(diary)).toBe(true);
    expect(isDayOneCategory(BUILTINS.find((category) => category.builtin === 'event'))).toBe(false);
  });
});

describe('diary title numbering', () => {
  it('adds one to the trailing number of the most recently saved title', () => {
    const entries = [
      entry({ id: 'old', updatedAt: 100, values: { title: 'せーくんへ日記。5211' } }),
      entry({ id: 'new', updatedAt: 200, values: { title: 'せーくんへ日記。10' } }),
    ];
    expect(nextDiaryTitle(entries, diary)).toBe('せーくんへ日記。11');
  });

  it('ignores a newer title that has no trailing number', () => {
    const entries = [
      entry({ id: 'numbered', updatedAt: 100, createdAt: 100, values: { title: 'せーくんへ日記。5211' } }),
      entry({ id: 'plain', updatedAt: 300, createdAt: 300, values: { title: '散歩' } }),
    ];
    expect(nextDiaryTitle(entries, diary)).toBe('せーくんへ日記。5212');
  });

  it('leaves the prefix when the category has no numbered title', () => {
    expect(nextDiaryTitle([], diary)).toBe(DIARY_TITLE_PREFIX);
    expect(nextDiaryTitle([entry({ id: 'a', updatedAt: 1, values: { title: 'せーくんへ日記。' } })], diary)).toBe('せーくんへ日記。');
  });

  it('reads full-width digits and does not look at other categories', () => {
    expect(trailingTitleNumber('せーくんへ日記。５２１１')).toBe(5211);
    const other = entry({ id: 'other', updatedAt: 999, categoryId: 'cat_event', values: { title: 'せーくんへ日記。99' } });
    const own = entry({ id: 'own', updatedAt: 1, values: { title: 'せーくんへ日記。5211' } });
    expect(nextDiaryTitle([other, own], diary)).toBe('せーくんへ日記。5212');
  });
});

describe('pipinote shortcut payload', () => {
  const record = entry({
    id: 'e1',
    updatedAt: 1,
    values: {
      title: 'せーくんへ日記。5212',
      at: '2026-12-15T21:05',
      body: '公園まで散歩して、カフェで"コーヒー"。',
    },
  });

  it('keeps the written local datetime and does not add the shortcut markdown', () => {
    expect(dayOneDateStamp('2026-12-15T21:05')).toBe('2026-12-15T21:05:00');
    expect(dayOneDateStamp('2026-12-15T21:05:07')).toBe('2026-12-15T21:05:07');
    const payload = dayOnePayload(record, diary);
    expect(payload).toEqual({
      title: 'せーくんへ日記。5212',
      date: '2026-12-15T21:05:00',
      body: '公園まで散歩して、カフェで"コーヒー"。',
    });
    expect(JSON.stringify(payload)).not.toContain('\\n---\\n');
    expect(JSON.stringify(payload)).not.toContain('# ');
  });

  it('builds the shortcut URL from one JSON object', () => {
    const payload = dayOnePayload(record, diary)!;
    const url = dayOneShortcutUrl(payload);
    expect(url.startsWith(`shortcuts://run-shortcut?name=${DAYONE_SHORTCUT_NAME}&input=text&text=`)).toBe(true);
    expect(DAYONE_SHORTCUT_NAME).toBe('pipinote');
    const text = decodeURIComponent(url.slice(url.indexOf('text=') + 5));
    expect(JSON.parse(text)).toEqual(payload);
  });

  it('refuses a record with no written datetime', () => {
    expect(dayOnePayload(entry({ id: 'x', updatedAt: 1, values: { title: 'せーくんへ日記。1', body: '本文' } }), diary)).toBeNull();
  });
});

describe('bulk send plan', () => {
  it('hands the current shortcut one record and keeps the rest pending', () => {
    const older = entry({
      id: 'older',
      updatedAt: 1,
      values: { title: 'せーくんへ日記。5210', at: '2026-12-16T22:10', body: '本' },
    });
    const newer = entry({
      id: 'newer',
      updatedAt: 2,
      values: { title: 'せーくんへ日記。5212', at: '2026-12-17T21:05', body: '散歩' },
    });
    const linked = entry({
      id: 'linked',
      updatedAt: 3,
      dayOneLinked: true,
      values: { title: 'せーくんへ日記。5213', at: '2026-12-17T22:00', body: '済' },
    });
    const plan = dayOneSendPlan([older, newer, linked], diary, new Set(['older', 'newer', 'linked']));
    expect(plan.next?.id).toBe('newer');
    expect(plan.pendingIds).toEqual(['older']);
    const url = dayOneShortcutUrl(dayOnePayload(plan.next!, diary)!);
    const text = JSON.parse(decodeURIComponent(url.slice(url.indexOf('text=') + 5))) as { title: string };
    expect(text.title).toBe('せーくんへ日記。5212');
    expect(url).not.toContain('5210');
  });
});

describe('day one link state', () => {
  const linked = entry({ id: 'e1', updatedAt: 2, dayOneLinked: true, values: { title: '題' } });

  it('survives plain storage, encrypted storage, and backup', async () => {
    expect((await decryptEntry(entryToStored(linked), null)).dayOneLinked).toBe(true);
    const unlinked = entry({ id: 'e2', updatedAt: 2, dayOneLinked: false, values: { title: '題' } });
    expect((await decryptEntry(entryToStored(unlinked), null)).dayOneLinked).toBe(false);
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const sealed = await encryptEntry(linked, key);
    expect(sealed).not.toHaveProperty('dayOneLinked');
    expect((await decryptEntry(sealed, key)).dayOneLinked).toBe(true);
    expect((await decryptEntry(await encryptEntry(unlinked, key), key)).dayOneLinked).toBe(false);

    const opened = normalizeBackup({
      magic: 'hibi-note',
      v: 1,
      categories: [diary],
      entries: [linked, unlinked],
    });
    expect(opened.entries.map((item) => item.dayOneLinked)).toEqual([true, false]);
  });

  it('syncs inside the encrypted entry payload', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const couple = await coupleKeyFromPassphrase('ふたりの合言葉です', salt, 1_000);
    const category: Category = { ...diary, sharing: 'shared', updatedAt: 10 };
    const rows = new Map<string, CipherRecord>();
    const transport = (userId: string): SyncTransport => ({
      pullRecords: async () => [...rows.values()].map((row) => ({ ...row })),
      pushRecords: async (records) => {
        for (const record of records) rows.set(`${record.kind}:${record.id}`, { ...record, authorId: userId });
      },
    });
    const sent = entry({
      id: 'diary-1',
      updatedAt: 20,
      dayOneLinked: false,
      values: { title: 'せーくんへ日記。1', at: '2026-12-17T21:05', body: '本文' },
    });
    await runSyncCycle({
      transport: transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [category],
      entries: [{ ...sent, dayOneLinked: true }],
      tombstones: [],
    });
    const received = await runSyncCycle({
      transport: transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [],
      entries: [],
      tombstones: [],
    });
    expect(received.entries.find((item) => item.id === 'diary-1')?.dayOneLinked).toBe(true);

    await runSyncCycle({
      transport: transport('user-a'),
      key: couple.key,
      selfId: 'user-a',
      categories: [category],
      entries: [{ ...sent, updatedAt: 30, dayOneLinked: false }],
      tombstones: [],
    });
    const unmarked = await runSyncCycle({
      transport: transport('user-b'),
      key: couple.key,
      selfId: 'user-b',
      categories: [category],
      entries: [],
      tombstones: [],
    });
    expect(unmarked.entries.find((item) => item.id === 'diary-1')?.dayOneLinked).toBe(false);
  });
});

describe('day one screens', () => {
  it('opens the bulk screen and keeps 記す on the left until a saved diary entry', () => {
    expect(parseHash('#/c/cat_diary/send')).toEqual({ name: 'dayone-send', categoryId: 'cat_diary' });
    expect(parseHash('#/c/cat_diary/new')).toEqual({ name: 'entry-new', categoryId: 'cat_diary' });
    const fresh = entryActionsHtml(false, false, true);
    expect(fresh.indexOf('>記す<')).toBeLessThan(fresh.indexOf('連続で記す'));
    expect(fresh).not.toContain('Day Oneに送る');
    const editing = entryActionsHtml(true, false, true);
    expect(editing.indexOf('Day Oneに送る')).toBeLessThan(editing.indexOf('>記す<'));
    expect(editing).not.toContain('連続で記す');
  });
});
