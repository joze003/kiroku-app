import { describe, expect, it } from 'vitest';
import { BUILTINS } from '../src/model';
import { buildRecap, compareText, isAccountCategory, shiftSpan } from '../src/recap';
import type { Category, Entry } from '../src/types';

const alcohol = BUILTINS.find((category) => category.builtin === 'alcohol')!;
const karaoke = BUILTINS.find((category) => category.builtin === 'karaoke')!;
const night = BUILTINS.find((category) => category.builtin === 'night')!;
const accounts = BUILTINS.find((category) => category.builtin === 'accounts')!;

function entry(partial: Partial<Entry> & Pick<Entry, 'id' | 'categoryId' | 'values'>): Entry {
  return { createdAt: 0, updatedAt: 0, pinned: false, ...partial };
}

describe('recap', () => {
  const categories: Category[] = [alcohol, karaoke, night, accounts];

  it('sums a month, compares it with the previous one, and skips the account vault', () => {
    const entries: Entry[] = [
      entry({ id: 'a', categoryId: alcohol.id, createdAt: new Date(2026, 11, 2, 20).getTime(), values: { name: 'ハイボール', amount: 2, rating: 4 } }),
      entry({ id: 'b', categoryId: alcohol.id, createdAt: new Date(2026, 11, 3, 20).getTime(), values: { name: 'ハイボール', amount: 1, rating: 5 } }),
      entry({ id: 'c', categoryId: alcohol.id, createdAt: new Date(2026, 11, 3, 21).getTime(), values: { name: 'ワイン', amount: 1, type: ['ワイン'] } }),
      entry({ id: 'd', categoryId: karaoke.id, createdAt: new Date(2026, 11, 4, 22).getTime(), values: { song: '夜に駆ける', status: ['歌った'] } }),
      entry({ id: 'prev', categoryId: alcohol.id, createdAt: new Date(2026, 10, 30, 20).getTime(), values: { name: 'ビール', amount: 1 } }),
      entry({ id: 'vault', categoryId: accounts.id, createdAt: new Date(2026, 11, 5, 9).getTime(), values: { service: '銀行', password: 'Secret@Pass9' } }),
      entry({ id: 'night', categoryId: night.id, createdAt: new Date(2026, 11, 6, 1).getTime(), values: { count: 1, memo: '内緒' } }),
    ];
    const recap = buildRecap(categories, entries, { kind: 'month', year: 2026, month: 11 });
    expect(isAccountCategory(accounts)).toBe(true);
    expect(recap.total).toBe(5);
    expect(recap.previousTotal).toBe(1);
    expect(recap.compareText).toBe(compareText('month', 4));
    expect(recap.activeDays).toBe(4);
    expect(recap.longestStreak).toBe(3);
    expect(recap.topCategory).toMatchObject({ name: 'お酒', count: 3 });
    expect(recap.busiestDay?.count).toBe(2);
    expect(recap.rating).toEqual({ average: 4.5, count: 2 });
    expect(recap.highlights.map((row) => row.value)).toContain('4杯');
    expect(recap.highlights.map((row) => row.value).join(' ')).toContain('ハイボール');
    expect(JSON.stringify(recap)).not.toContain('Secret@Pass9');
    expect(JSON.stringify(recap)).not.toContain('銀行');
    expect(recap.categories.map((row) => row.name)).toContain('夜の記録');
    expect(recap.secretsOmitted).toBe(false);

    const shared = buildRecap(categories, entries, { kind: 'month', year: 2026, month: 11 }, { hideSecrets: true });
    expect(shared.total).toBe(4);
    expect(shared.categories.map((row) => row.name)).not.toContain('夜の記録');
    expect(JSON.stringify(shared)).not.toContain('内緒');
    expect(shared.secretsOmitted).toBe(true);
  });

  it('does not move past the current month', () => {
    const now = new Date(2026, 11, 16);
    expect(shiftSpan({ kind: 'month', year: 2026, month: 11 }, 1, now)).toEqual({ kind: 'month', year: 2026, month: 11 });
    expect(shiftSpan({ kind: 'month', year: 2026, month: 11 }, -1, now)).toEqual({ kind: 'month', year: 2026, month: 10 });
    expect(shiftSpan({ kind: 'year', year: 2026, month: 0 }, 1, now).year).toBe(2026);
  });
});
