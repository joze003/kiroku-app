import { describe, expect, it } from 'vitest';
import { categoryEditorMarkup } from '../src/views/categories';
import { categoryNotifyHtml } from '../src/views/category-notify';
import { notificationsHtml } from '../src/views/notifications';
import { MENU_LINKS } from '../src/views/menu';
import { parseHash } from '../src/router';
import {
  DEFAULT_NOTIFY,
  deadlineDateOf,
  jstClock,
  lastRecordedDate,
  normalizeNotify,
  notificationsActive,
  planNotificationRows,
  timeOptions,
} from '../src/notify';
import { dueDailyReminders, dueDeadlineReminders, timeSlot } from '../supabase/functions/push-notify/schedule';
import { categoryToStored, decryptCategory } from '../src/vault';
import type { Category, Entry } from '../src/types';

const coupon: Category = {
  id: 'cat_coupon',
  name: 'クーポン',
  icon: '🎁',
  color: '#E07A5F',
  secret: false,
  sort: 10,
  fields: [
    { id: 'title', label: '名前', type: 'text', quick: true },
    { id: 'due', label: '期限', type: 'deadline' },
  ],
  notify: {
    ...DEFAULT_NOTIFY,
    enabled: true,
    deadlineEnabled: true,
    deadlineDays: [0, 3],
    deadlineTime: '09:00',
    dailyEnabled: true,
    dailyTime: '21:00',
    partnerUpdateEnabled: true,
  },
};

const secret: Category = {
  ...coupon,
  id: 'cat_secret',
  name: '内緒',
  secret: true,
};

function entry(partial: Partial<Entry> & Pick<Entry, 'id'>): Entry {
  return {
    categoryId: coupon.id,
    createdAt: Date.parse('2026-12-20T12:00:00+09:00'),
    updatedAt: Date.parse('2026-12-20T12:00:00+09:00'),
    pinned: false,
    values: { title: 'スーパー20%OFF', due: '2026-12-27' },
    ...partial,
  };
}

describe('category notify settings', () => {
  it('fills defaults and drops secret categories', () => {
    expect(normalizeNotify(undefined)).toBeUndefined();
    expect(normalizeNotify({ enabled: true, deadlineDays: [1, 9], deadlineTime: '25:00' })).toEqual({
      enabled: true,
      deadlineEnabled: false,
      deadlineDays: [1],
      deadlineTime: '09:00',
      dailyEnabled: false,
      dailyTime: '21:00',
      dailySkipIfRecorded: true,
      partnerUpdateEnabled: false,
    });
    expect(normalizeNotify({ enabled: true }, true)).toBeUndefined();
    expect(notificationsActive(secret)).toBe(false);
    expect(timeOptions()).toHaveLength(96);
    expect(timeOptions()[0]).toBe('00:00');
    expect(timeOptions().at(-1)).toBe('23:45');
  });

  it('keeps notify on a stored non-secret category', async () => {
    const stored = categoryToStored(coupon);
    expect(stored.notify?.enabled).toBe(true);
    expect((await decryptCategory(stored, null)).notify?.deadlineDays).toEqual([0, 3]);
  });
});

describe('notification index planning', () => {
  it('uploads reminder rows only for enabled non-secret categories', () => {
    const rows = planNotificationRows('house', [coupon, secret], [entry({ id: 'e1' }), entry({ id: 'e2', completed: true })]);
    expect(rows.categories).toHaveLength(1);
    expect(rows.categories[0]?.category_id).toBe('cat_coupon');
    expect(rows.reminders.map((row) => row.entry_id)).toEqual(['e1']);
    expect(rows.reminders[0]?.title).toBe('スーパー20%OFF');
    expect(rows.reminders[0]?.deadline_date).toBe('2026-12-27');
    expect(deadlineDateOf(entry({ id: 'e1' }), coupon)).toBe('2026-12-27');
  });

  it('keeps notified keys when the deadline and timing stay the same', () => {
    const first = planNotificationRows('house', [coupon], [entry({ id: 'e1' })]);
    const again = planNotificationRows('house', [coupon], [entry({ id: 'e1' })], [
      { ...first.reminders[0]!, notified_keys: ['2026-12-27|3|09:00'] },
    ]);
    expect(again.reminders[0]?.notified_keys).toEqual(['2026-12-27|3|09:00']);
    const moved = planNotificationRows('house', [coupon], [entry({ id: 'e1', values: { title: 'スーパー20%OFF', due: '2026-12-28' } })], [
      { ...first.reminders[0]!, notified_keys: ['2026-12-27|3|09:00'] },
    ]);
    expect(moved.reminders[0]?.notified_keys).toEqual([]);
  });

  it('records the latest JST day for daily skip', () => {
    expect(lastRecordedDate(coupon, [entry({ id: 'e1' }), entry({ id: 'e2', createdAt: Date.parse('2026-12-23T01:00:00+09:00') })])).toBe('2026-12-23');
  });
});

describe('cron reminder matching', () => {
  const reminder = {
    household_id: 'house',
    entry_id: 'e1',
    category_id: 'cat_coupon',
    category_name: 'クーポン',
    title: 'スーパー20%OFF',
    deadline_date: '2026-12-27',
    notify_days: [0, 3],
    notify_time: '09:00',
    notified_keys: [] as string[],
  };

  it('fires deadline reminders in the matching JST 15-minute slot', () => {
    const atNine = new Date('2026-12-24T00:07:00Z'); // 09:07 JST
    expect(jstClock(atNine).slot).toBe('09:00');
    expect(timeSlot('09:00')).toBe('09:00');
    expect(dueDeadlineReminders([reminder], atNine)).toHaveLength(1);
    expect(dueDeadlineReminders([{ ...reminder, notified_keys: ['2026-12-27|3|09:00'] }], atNine)).toHaveLength(0);
    expect(dueDeadlineReminders([reminder], new Date('2026-12-24T00:20:00Z'))).toHaveLength(0);
  });

  it('skips a daily reminder when today already has a record', () => {
    const atNinePm = new Date('2026-12-23T12:05:00Z'); // 21:05 JST
    const daily = {
      household_id: 'house',
      category_id: 'cat_coupon',
      category_name: 'クーポン',
      daily_enabled: true,
      daily_time: '21:00',
      daily_skip_if_recorded: true,
      last_recorded_date: '2026-12-23',
      last_daily_notified_date: null,
    };
    expect(dueDailyReminders([daily], atNinePm)).toHaveLength(0);
    expect(dueDailyReminders([{ ...daily, last_recorded_date: '2026-12-22' }], atNinePm)).toHaveLength(1);
    expect(dueDailyReminders([{ ...daily, last_recorded_date: '2026-12-22', last_daily_notified_date: '2026-12-23' }], atNinePm)).toHaveLength(0);
  });
});

describe('notification screens', () => {
  it('adds 通知設定 next to the other settings links', () => {
    expect(MENU_LINKS.find(([href]) => href === '/notifications')).toEqual(['/notifications', '通', '通知設定']);
    expect(parseHash('#/notifications')).toEqual({ name: 'notifications' });
    const html = notificationsHtml('ready');
    expect(html).toContain('このiPhoneで通知を受け取る');
    expect(html).toContain('通知オン・受信準備OK');
    expect(html).toContain('テスト通知を送る');
    expect(notificationsHtml('sync')).toContain('同期未接続');
    expect(notificationsHtml('homescreen')).toContain('ホーム画面に追加が必要');
  });

  it('shows category reminder controls and locks secrets off', () => {
    const html = categoryEditorMarkup(coupon);
    expect(html).toContain('通知に中身を出す');
    expect(html).toContain('期限リマインド');
    expect(html).toContain('毎日リマインド');
    expect(html).toContain('相手の更新通知');
    expect(html).toContain('今日すでに記録があれば鳴らさない');
    expect(html).toContain('data-deadline-day="0"');
    expect(html).toContain('value="09:00"');
    const locked = categoryNotifyHtml(secret);
    expect(locked).toContain('シークレットは常にオフ');
    expect(locked).toContain('disabled');
    expect(locked).not.toContain('期限リマインド');
  });
});
