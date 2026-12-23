import { entryTitle, occurredAt, parseFieldDate, todayISO } from './model';
import type { Category, CategoryNotify, Entry } from './types';

export const DEADLINE_DAY_OPTIONS = [0, 1, 3, 7] as const;
export const DEFAULT_DEADLINE_DAYS = [0, 3];
export const DEFAULT_DEADLINE_TIME = '09:00';
export const DEFAULT_DAILY_TIME = '21:00';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_NOTIFY: CategoryNotify = {
  enabled: false,
  deadlineEnabled: false,
  deadlineDays: [...DEFAULT_DEADLINE_DAYS],
  deadlineTime: DEFAULT_DEADLINE_TIME,
  dailyEnabled: false,
  dailyTime: DEFAULT_DAILY_TIME,
  dailySkipIfRecorded: true,
  partnerUpdateEnabled: false,
};

export function timeOptions(): string[] {
  const options: string[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of [0, 15, 30, 45]) {
      options.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
    }
  }
  return options;
}

export function normalizeTime(value: unknown, fallback: string): string {
  return typeof value === 'string' && TIME_RE.test(value) ? value : fallback;
}

export function normalizeDeadlineDays(value: unknown): number[] {
  const allowed = new Set<number>(DEADLINE_DAY_OPTIONS);
  const days = Array.isArray(value)
    ? value.map((item) => Number(item)).filter((item) => allowed.has(item))
    : [];
  const unique = [...new Set(days)].sort((a, b) => a - b);
  return unique.length ? unique : [...DEFAULT_DEADLINE_DAYS];
}

/** Secret categories never keep notification settings. */
export function normalizeNotify(raw: unknown, secret = false): CategoryNotify | undefined {
  if (secret) return undefined;
  if (!raw || typeof raw !== 'object') return undefined;
  const row = raw as Partial<CategoryNotify>;
  return {
    enabled: row.enabled === true,
    deadlineEnabled: row.deadlineEnabled === true,
    deadlineDays: normalizeDeadlineDays(row.deadlineDays),
    deadlineTime: normalizeTime(row.deadlineTime, DEFAULT_DEADLINE_TIME),
    dailyEnabled: row.dailyEnabled === true,
    dailyTime: normalizeTime(row.dailyTime, DEFAULT_DAILY_TIME),
    dailySkipIfRecorded: row.dailySkipIfRecorded !== false,
    partnerUpdateEnabled: row.partnerUpdateEnabled === true,
  };
}

export function notifyOf(category: Pick<Category, 'notify' | 'secret'>): CategoryNotify {
  return normalizeNotify(category.notify, category.secret) ?? { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_DEADLINE_DAYS] };
}

export function notificationsActive(category: Pick<Category, 'notify' | 'secret'>): boolean {
  return !category.secret && notifyOf(category).enabled;
}

export function jstDateISO(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function jstDateFromTs(ts: number): string {
  return jstDateISO(new Date(ts));
}

export function jstClock(date = new Date()): { date: string; time: string; slot: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  const minute = Number(pick('minute'));
  const slotMinute = Number.isFinite(minute) ? Math.floor(minute / 15) * 15 : 0;
  const dateIso = `${pick('year')}-${pick('month')}-${pick('day')}`;
  return {
    date: dateIso,
    time: `${hour}:${pick('minute')}`,
    slot: `${hour}:${String(slotMinute).padStart(2, '0')}`,
  };
}

export function addDaysISO(iso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function daysBetweenISO(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return Number.NaN;
  return Math.round((end - start) / 86_400_000);
}

export function deadlineDateOf(entry: Entry, category: Category): string | null {
  const field = category.fields.find((item) => item.type === 'deadline');
  if (!field) return null;
  const value = entry.values[field.id];
  if (typeof value !== 'string' || !value) return null;
  const dateOnly = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  if (dateOnly) return dateOnly[1]!;
  const parsed = parseFieldDate(value);
  if (!Number.isFinite(parsed)) return null;
  return todayISO(new Date(parsed));
}

export function lastRecordedDate(category: Category, entries: Entry[]): string | null {
  let latest: string | null = null;
  for (const entry of entries) {
    if (entry.categoryId !== category.id) continue;
    const day = jstDateFromTs(occurredAt(entry, category));
    if (!latest || day > latest) latest = day;
  }
  return latest;
}

export interface NotificationCategoryRow {
  household_id: string;
  category_id: string;
  category_name: string;
  daily_enabled: boolean;
  daily_time: string;
  daily_skip_if_recorded: boolean;
  last_recorded_date: string | null;
  updated_at: string;
}

export interface ReminderItemRow {
  household_id: string;
  entry_id: string;
  category_id: string;
  category_name: string;
  title: string;
  deadline_date: string;
  notify_days: number[];
  notify_time: string;
  notified_keys: string[];
  updated_at: string;
}

export function reminderKey(deadlineDate: string, days: number, time: string): string {
  return `${deadlineDate}|${days}|${time}`;
}

export function planNotificationRows(
  householdId: string,
  categories: Category[],
  entries: Entry[],
  previousReminders: Pick<ReminderItemRow, 'entry_id' | 'deadline_date' | 'notify_days' | 'notify_time' | 'notified_keys'>[] = [],
  now = new Date(),
): { categories: NotificationCategoryRow[]; reminders: ReminderItemRow[]; keepCategoryIds: Set<string>; keepEntryIds: Set<string> } {
  const previous = new Map(previousReminders.map((row) => [row.entry_id, row]));
  const updatedAt = now.toISOString();
  const categoryRows: NotificationCategoryRow[] = [];
  const reminderRows: ReminderItemRow[] = [];
  const keepCategoryIds = new Set<string>();
  const keepEntryIds = new Set<string>();

  for (const category of categories) {
    if (!notificationsActive(category)) continue;
    const notify = notifyOf(category);
    keepCategoryIds.add(category.id);
    categoryRows.push({
      household_id: householdId,
      category_id: category.id,
      category_name: category.name.slice(0, 40) || 'カテゴリ',
      daily_enabled: notify.dailyEnabled,
      daily_time: notify.dailyTime,
      daily_skip_if_recorded: notify.dailySkipIfRecorded,
      last_recorded_date: lastRecordedDate(category, entries),
      updated_at: updatedAt,
    });
    if (!notify.deadlineEnabled) continue;
    for (const entry of entries) {
      if (entry.categoryId !== category.id || entry.completed) continue;
      const deadline = deadlineDateOf(entry, category);
      if (!deadline) continue;
      const prev = previous.get(entry.id);
      const same =
        prev &&
        prev.deadline_date === deadline &&
        prev.notify_time === notify.deadlineTime &&
        [...(prev.notify_days ?? [])].sort((a, b) => a - b).join(',') === [...notify.deadlineDays].sort((a, b) => a - b).join(',');
      keepEntryIds.add(entry.id);
      reminderRows.push({
        household_id: householdId,
        entry_id: entry.id,
        category_id: category.id,
        category_name: category.name.slice(0, 40) || 'カテゴリ',
        title: entryTitle(entry, category).slice(0, 80) || category.name.slice(0, 80),
        deadline_date: deadline,
        notify_days: [...notify.deadlineDays],
        notify_time: notify.deadlineTime,
        notified_keys: same ? [...(prev.notified_keys ?? [])] : [],
        updated_at: updatedAt,
      });
    }
  }

  return { categories: categoryRows, reminders: reminderRows, keepCategoryIds, keepEntryIds };
}

export function partnerUpdateCopy(category: Category, entry: Entry, authorName?: string): { title: string; body: string } {
  const title = `【${category.name}】${entryTitle(entry, category)}`;
  const who = authorName?.trim();
  const body = who ? `${who}が記録を更新したよ` : '相手が記録を更新したよ';
  return { title: title.slice(0, 80), body };
}

export function deadlineNoticeCopy(categoryName: string, title: string, days: number, deadlineDate: string): { title: string; body: string } {
  const when = days === 0 ? '今日が期限' : `期限まであと${days}日`;
  const [, month, day] = deadlineDate.split('-');
  return {
    title: `【${categoryName}】${title}`.slice(0, 80),
    body: `${when}（${Number(month)}/${Number(day)}まで）`,
  };
}

export function dailyNoticeCopy(categoryName: string, time: string): { title: string; body: string } {
  return {
    title: `【${categoryName}】今日の記録はまだだよ`.slice(0, 80),
    body: `${time} の毎日リマインド`,
  };
}
