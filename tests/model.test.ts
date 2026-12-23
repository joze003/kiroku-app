import { describe, expect, it } from 'vitest';
import { BUILTINS, computeStats, dayKey, entryMatches, entrySubtitle, entryTitle, entryYears, fold, formatDayHeading, groupByDay, isPasswordField, matchingEntries, occurredAt, parseFieldDate, relativeDayHeading, startOfWeek, valueHas } from '../src/model';
import { dayGroupsMarkup } from '../src/ui';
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

  it('labels each day with the calendar date', () => {
    const today = new Date(2026, 11, 12, 8).getTime();
    const yesterday = new Date(2026, 11, 11, 23).getTime();
    const older = new Date(2026, 11, 10, 12).getTime();
    expect(formatDayHeading(older)).toBe('2026年12月10日（木）');
    expect(relativeDayHeading(today)).toBe(formatDayHeading(today));
    expect(relativeDayHeading(yesterday)).toBe(formatDayHeading(yesterday));
    expect(relativeDayHeading(older)).toBe(formatDayHeading(older));
    expect(relativeDayHeading(today)).not.toContain('今日');
    expect(relativeDayHeading(yesterday)).not.toContain('昨日');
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
    expect(relativeDayHeading(groups[0]!.ts)).toBe(formatDayHeading(groups[0]!.ts));
  });

  it('folds record lists by year and month, opening the newest ones', () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const older = new Date(2024, 0, 2, 9).getTime();
    const html = dayGroupsMarkup(
      [
        { key: '2026-12-18', ts: now, entries: [] },
        { key: '2026-11-02', ts: new Date(2026, 10, 2, 9).getTime(), entries: [] },
        { key: '2024-01-02', ts: older, entries: [] },
      ],
      'ない',
    );
    expect(html).toContain('2026年12月18日');
    expect(html).not.toContain('今日');
    expect(html).toContain('2026年11月2日');
    expect(html).toContain('2024年1月2日');
    const newest = html.indexOf('<details class="fold-year" open><summary>2026年</summary>');
    const olderYear = html.indexOf('<details class="fold-year"><summary>2024年</summary>');
    expect(newest).toBeGreaterThan(-1);
    expect(olderYear).toBeGreaterThan(newest);
    expect(html.indexOf('<details class="fold-month" open><summary>12月</summary>')).toBeGreaterThan(-1);
    expect(html).toContain('<details class="fold-month"><summary>11月</summary>');
    expect(html).toContain('<details class="fold-month"><summary>1月</summary>');
    const opened = dayGroupsMarkup(
      [
        { key: '2026-12-18', ts: now, entries: [] },
        { key: '2024-01-02', ts: older, entries: [] },
      ],
      'ない',
      true,
    );
    expect(opened).toContain('<details class="fold-year" open><summary>2024年</summary>');
    expect(opened).toContain('<details class="fold-month" open><summary>1月</summary>');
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

  it('counts 歌いたい and 歌った when status is a string or an array', () => {
    const karaoke = BUILTINS.find((category) => category.builtin === 'karaoke')!;
    const now = new Date(2026, 11, 6, 21).getTime();
    const entries: Entry[] = [
      { id: 'want', categoryId: karaoke.id, createdAt: now, updatedAt: now, pinned: false, values: { song: '未来', status: ['歌いたい'] } },
      { id: 'both', categoryId: karaoke.id, createdAt: now, updatedAt: now, pinned: false, values: { song: '夜に駆ける', artist: 'YOASOBI', status: ['歌った', '歌いたい'] } },
      { id: 'old', categoryId: karaoke.id, createdAt: now, updatedAt: now, pinned: false, values: { song: '残酷な天使', status: '歌った' } },
    ];
    expect(valueHas(['歌いたい'], '歌いたい')).toBe(true);
    expect(valueHas('歌った', '歌いたい')).toBe(false);
    const stats = computeStats([karaoke], entries, now);
    expect(stats.wantCount).toBe(2);
    expect(stats.topSongs.map((row) => row.label).sort()).toEqual(['夜に駆ける / YOASOBI', '残酷な天使']);
  });
});

describe('password fields', () => {
  it('hides account passwords in list titles and subtitles', () => {
    const accounts = BUILTINS.find((category) => category.builtin === 'accounts')!;
    const entry: Entry = {
      id: 'acct',
      categoryId: accounts.id,
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
      values: { service: '銀行', userId: '0099', password: 'Secret@Pass9', note: 'メモ' },
    };
    expect(isPasswordField(accounts.fields.find((field) => field.id === 'password')!)).toBe(true);
    expect(isPasswordField({ id: 'hint', label: 'パスワード' })).toBe(true);
    expect(isPasswordField({ id: 'note', label: 'メモ' })).toBe(false);
    expect(entryTitle(entry, accounts)).toBe('銀行');
    expect(entrySubtitle(entry, accounts)).not.toContain('Secret@Pass9');
    expect(entrySubtitle(entry, accounts)).toContain('0099');
    expect(entrySubtitle(entry, accounts)).toContain('メモ');
  });
});
