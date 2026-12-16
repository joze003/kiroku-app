import { describe, expect, it } from 'vitest';
import { BUILTINS } from '../src/model';
import { entryTally, formatTallyDigits } from '../src/tally';
import type { Category, Entry } from '../src/types';

const alcohol = BUILTINS.find((category) => category.builtin === 'alcohol')!;
const event = BUILTINS.find((category) => category.builtin === 'event')!;
const night = BUILTINS.find((category) => category.builtin === 'night')!;
const accounts = BUILTINS.find((category) => category.builtin === 'accounts')!;

function entry(partial: Partial<Entry> & Pick<Entry, 'id' | 'categoryId'>): Entry {
  return { createdAt: 0, updatedAt: 0, pinned: false, values: {}, ...partial };
}

const now = new Date(2026, 11, 16, 15, 0, 0);

describe('formatTallyDigits', () => {
  it('pads to four digits and keeps longer counts', () => {
    expect(formatTallyDigits(0)).toBe('0000');
    expect(formatTallyDigits(23)).toBe('0023');
    expect(formatTallyDigits(128)).toBe('0128');
    expect(formatTallyDigits(10000)).toBe('10000');
    expect(formatTallyDigits(-4)).toBe('0000');
  });
});

describe('entryTally', () => {
  it('counts the total, the current month, and the run ending today', () => {
    const entries = [
      entry({ id: 'a', categoryId: alcohol.id, createdAt: new Date(2026, 11, 14, 20).getTime() }),
      entry({ id: 'b', categoryId: alcohol.id, createdAt: new Date(2026, 11, 15, 20).getTime() }),
      entry({ id: 'c', categoryId: alcohol.id, createdAt: new Date(2026, 11, 16, 9).getTime() }),
      entry({ id: 'd', categoryId: alcohol.id, createdAt: new Date(2026, 11, 16, 21).getTime() }),
      entry({ id: 'old', categoryId: alcohol.id, createdAt: new Date(2026, 10, 30, 20).getTime() }),
    ];
    expect(entryTally([alcohol], entries, now)).toEqual({ total: 5, month: 4, streak: 3 });
  });

  it('keeps the streak through yesterday when today is still empty, and breaks on a gap', () => {
    const throughYesterday = [
      entry({ id: 'a', categoryId: alcohol.id, createdAt: new Date(2026, 11, 14, 20).getTime() }),
      entry({ id: 'b', categoryId: alcohol.id, createdAt: new Date(2026, 11, 15, 20).getTime() }),
    ];
    expect(entryTally([alcohol], throughYesterday, now).streak).toBe(2);

    const gap = [
      entry({ id: 'a', categoryId: alcohol.id, createdAt: new Date(2026, 11, 14, 20).getTime() }),
      entry({ id: 'c', categoryId: alcohol.id, createdAt: new Date(2026, 11, 16, 9).getTime() }),
    ];
    expect(entryTally([alcohol], gap, now).streak).toBe(1);

    const stale = [entry({ id: 'a', categoryId: alcohol.id, createdAt: new Date(2026, 11, 13, 20).getTime() })];
    expect(entryTally([alcohol], stale, now).streak).toBe(0);
  });

  it('uses the record date instead of the save time', () => {
    const entries = [
      entry({
        id: 'moved',
        categoryId: event.id,
        createdAt: new Date(2026, 0, 1, 12).getTime(),
        values: { at: '2026-12-16T21:00' },
      }),
      entry({
        id: 'yesterday',
        categoryId: event.id,
        createdAt: new Date(2026, 0, 1, 12).getTime(),
        values: { at: '2026-12-15T21:00' },
      }),
      entry({
        id: 'back',
        categoryId: event.id,
        createdAt: new Date(2026, 11, 16, 12).getTime(),
        values: { at: '2026-11-30T21:00' },
      }),
    ];
    expect(entryTally([event], entries, now)).toEqual({ total: 3, month: 2, streak: 2 });
  });

  it('skips the account vault and hidden secrets, including secret-only streaks', () => {
    const categories: Category[] = [alcohol, night, accounts];
    const entries = [
      entry({ id: 'drink', categoryId: alcohol.id, createdAt: new Date(2026, 11, 14, 20).getTime(), values: { name: 'ハイボール' } }),
      entry({ id: 'night', categoryId: night.id, createdAt: new Date(2026, 11, 15, 23).getTime(), values: { memo: '内緒' } }),
      entry({ id: 'night2', categoryId: night.id, createdAt: new Date(2026, 11, 16, 23).getTime(), values: { memo: '内緒' } }),
      entry({ id: 'vault', categoryId: accounts.id, createdAt: new Date(2026, 11, 16, 9).getTime(), values: { service: '銀行', password: 'Secret@Pass9' } }),
    ];
    const hidden = entryTally(categories, entries, now, { hideSecrets: true });
    expect(hidden).toEqual({ total: 1, month: 1, streak: 0 });
    expect(JSON.stringify(hidden)).not.toContain('Secret@Pass9');
    expect(JSON.stringify(hidden)).not.toContain('内緒');

    const shown = entryTally(categories, entries, now, { hideSecrets: false });
    expect(shown).toEqual({ total: 3, month: 3, streak: 3 });
    expect(JSON.stringify(shown)).not.toContain('Secret@Pass9');
  });

  it('ignores a future day and rows whose category is missing', () => {
    const entries = [
      entry({ id: 'later', categoryId: alcohol.id, createdAt: new Date(2026, 11, 17, 9).getTime() }),
      entry({ id: 'gone', categoryId: 'missing', createdAt: new Date(2026, 11, 16, 9).getTime() }),
    ];
    expect(entryTally([alcohol], entries, now)).toEqual({ total: 1, month: 1, streak: 0 });
    expect(entryTally([], [], now)).toEqual({ total: 0, month: 0, streak: 0 });
  });
});
