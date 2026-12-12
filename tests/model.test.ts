import { describe, expect, it } from 'vitest';
import { computeStats, dayKey, entryMatches, entryYears, fold, formatDayHeading, groupByDay, matchingEntries, occurredAt, parseFieldDate, relativeDayHeading, startOfWeek } from '../src/model';
import type { Category, Entry } from '../src/types';

const alcohol: Category = {
  id: 'cat_alcohol',
  builtin: 'alcohol',
  name: 'お酒',
  icon: '🍺',
  color: '#F4A261',
  secret: false,
  sort: 10,
  fields: [
    { id: 'name', label: 'お酒の名前', type: 'text' },
    { id: 'amount', label: '杯数', type: 'number', quick: true, unit: '杯' },
  ],
};

const event: Category = {
  id: 'cat_event',
  builtin: 'event',
  name: 'イベント',
  icon: '📅',
  color: '#81B29A',
  secret: false,
  sort: 20,
  fields: [{ id: 'at', label: '日時', type: 'date', withTime: true }],
};

describe('dates and search', () => {
  it('keeps a date-only field on that local calendar day', () => {
    const entry: Entry = {
      id: 'e',
      categoryId: event.id,
      createdAt: Date.parse('2026-12-05T15:00:00Z'),
      updatedAt: 0,
      pinned: false,
      values: { at: '2026-12-06' },
    };
    expect(dayKey(occurredAt(entry, event))).toBe('2026-12-06');
    expect(dayKey(parseFieldDate('2026-12-06'))).toBe('2026-12-06');
  });

  it('labels today and yesterday, and keeps older days on the calendar', () => {
    const now = new Date(2026, 11, 12, 21).getTime();
    const today = new Date(2026, 11, 12, 8).getTime();
    const yesterday = new Date(2026, 11, 11, 23).getTime();
    const older = new Date(2026, 11, 10, 12).getTime();
    expect(relativeDayHeading(today, now)).toBe('今日');
    expect(relativeDayHeading(yesterday, now)).toBe('昨日');
    expect(relativeDayHeading(older, now)).toBe(formatDayHeading(older));
  });

  it('groups entries under their day, newest first', () => {
    const now = new Date(2026, 11, 12, 21).getTime();
    const earlier = new Date(2026, 11, 10, 12).getTime();
    const entries: Entry[] = [
      { id: 'old', categoryId: alcohol.id, createdAt: earlier, updatedAt: earlier, pinned: false, values: { name: 'ワイン' } },
      { id: 'new', categoryId: alcohol.id, createdAt: now, updatedAt: now, pinned: true, values: { name: 'ハイボール' } },
    ];
    const groups = groupByDay([alcohol], entries);
    expect(groups.map((group) => group.entries.map((entry) => entry.id))).toEqual([['new'], ['old']]);
    expect(relativeDayHeading(groups[0]!.ts, now)).toBe('今日');
  });

  it('starts weeks on Monday', () => {
    const sunday = new Date(2026, 11, 6).getTime();
    expect(dayKey(startOfWeek(sunday))).toBe('2026-11-30');
  });

  it('filters only dates inside the selected week and month', () => {
    const now = new Date(2026, 11, 12, 12).getTime();
    const makeEntry = (id: string, date: string): Entry => ({
      id,
      categoryId: event.id,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      values: { at: date },
    });
    const previousSunday = makeEntry('previous-sunday', '2026-12-06');
    const currentMonday = makeEntry('current-monday', '2026-12-07');
    const currentSunday = makeEntry('current-sunday', '2026-12-13');
    const nextMonday = makeEntry('next-monday', '2026-12-14');
    expect(entryMatches(previousSunday, event, '', {}, 'week', now)).toBe(false);
    expect(entryMatches(currentMonday, event, '', {}, 'week', now)).toBe(true);
    expect(entryMatches(currentSunday, event, '', {}, 'week', now)).toBe(true);
    expect(entryMatches(nextMonday, event, '', {}, 'week', now)).toBe(false);
    expect(entryMatches(makeEntry('last-month', '2026-11-30'), event, '', {}, 'month', now)).toBe(false);
    expect(entryMatches(currentMonday, event, '', {}, 'month', now)).toBe(true);
    expect(entryMatches(makeEntry('next-month', '2027-01-01'), event, '', {}, 'month', now)).toBe(false);
  });

  it('offers historical years that have records', () => {
    const entries: Entry[] = [
      { id: 'old', categoryId: event.id, createdAt: 0, updatedAt: 0, pinned: false, values: { at: '2021-06-01' } },
      { id: 'new', categoryId: event.id, createdAt: 0, updatedAt: 0, pinned: false, values: { at: '2024-06-01' } },
    ];
    expect(entryYears([event], entries)).toEqual(expect.arrayContaining([2021, 2024, new Date().getFullYear()]));
  });

  it('folds katakana and hiragana together', () => {
    const entry: Entry = {
      id: 'e',
      categoryId: alcohol.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      pinned: false,
      values: { name: 'ハイボール' },
    };
    expect(fold('ビール')).toBe(fold('びーる'));
    expect(entryMatches(entry, alcohol, 'はいぼーる', {}, 'all')).toBe(true);
    expect(entryMatches(entry, alcohol, 'ワイン', {}, 'all')).toBe(false);
  });

  it('searches across categories and leaves a blank query unmatched', () => {
    const now = Date.now();
    const drink: Entry = { id: 'drink', categoryId: alcohol.id, createdAt: now, updatedAt: now, pinned: false, values: { name: 'ハイボール' } };
    const party: Entry = { id: 'party', categoryId: event.id, createdAt: now - 1000, updatedAt: now, pinned: false, values: { at: '2026-12-06' } };
    expect(matchingEntries([alcohol, event], [drink, party], '   ')).toEqual([]);
    expect(matchingEntries([alcohol, event], [drink, party], 'はいぼーる').map((item) => item.id)).toEqual(['drink']);
    expect(matchingEntries([alcohol, event], [drink, party], 'イベント').map((item) => item.id)).toEqual(['party']);
  });
});

describe('stats', () => {
  it('counts drinks in the current week and ranks them', () => {
    const now = new Date(2026, 11, 6, 21, 0).getTime();
    const entries: Entry[] = [
      { id: 'a', categoryId: alcohol.id, createdAt: now, updatedAt: now, pinned: false, values: { name: 'ハイボール', amount: 2 } },
      { id: 'b', categoryId: alcohol.id, createdAt: now - 86_400_000, updatedAt: now, pinned: false, values: { name: 'ハイボール', amount: 1 } },
      { id: 'c', categoryId: alcohol.id, createdAt: now - 20 * 86_400_000, updatedAt: now, pinned: false, values: { name: 'ワイン', amount: 1 } },
    ];
    const stats = computeStats([alcohol], entries, now);
    expect(stats.weekCount).toBe(2);
    expect(stats.monthCount).toBe(2);
    expect(stats.topDrinks[0]).toMatchObject({ label: 'ハイボール', sum: 3, count: 2 });
  });
});
