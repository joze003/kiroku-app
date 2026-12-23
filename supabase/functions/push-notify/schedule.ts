/** Pure JST reminder matching. Used by the Edge Function and unit tests. */

export function jstClock(date = new Date()): { date: string; slot: string } {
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
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    slot: `${hour}:${String(slotMinute).padStart(2, '0')}`,
  };
}

export function timeSlot(value: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return '';
  const minute = Math.floor(Number(match[2]) / 15) * 15;
  return `${match[1]}:${String(minute).padStart(2, '0')}`;
}

export function daysBetweenISO(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return Number.NaN;
  return Math.round((end - start) / 86_400_000);
}

export function reminderKey(deadlineDate: string, days: number, time: string): string {
  return `${deadlineDate}|${days}|${time}`;
}

export interface ReminderRow {
  household_id: string;
  entry_id: string;
  category_id: string;
  category_name: string;
  title: string;
  deadline_date: string;
  notify_days: number[];
  notify_time: string;
  notified_keys: string[];
}

export interface DailyRow {
  household_id: string;
  category_id: string;
  category_name: string;
  daily_enabled: boolean;
  daily_time: string;
  daily_skip_if_recorded: boolean;
  last_recorded_date: string | null;
  last_daily_notified_date: string | null;
}

export function dueDeadlineReminders(rows: ReminderRow[], now = new Date()): { row: ReminderRow; days: number; key: string }[] {
  const clock = jstClock(now);
  const due: { row: ReminderRow; days: number; key: string }[] = [];
  for (const row of rows) {
    if (timeSlot(row.notify_time) !== clock.slot) continue;
    const deadline = String(row.deadline_date).slice(0, 10);
    const days = daysBetweenISO(clock.date, deadline);
    if (!row.notify_days.includes(days)) continue;
    const key = reminderKey(deadline, days, row.notify_time);
    if ((row.notified_keys ?? []).includes(key)) continue;
    due.push({ row, days, key });
  }
  return due;
}

export function dueDailyReminders(rows: DailyRow[], now = new Date()): DailyRow[] {
  const clock = jstClock(now);
  return rows.filter((row) => {
    if (!row.daily_enabled) return false;
    if (timeSlot(row.daily_time) !== clock.slot) return false;
    if (row.last_daily_notified_date && String(row.last_daily_notified_date).slice(0, 10) === clock.date) return false;
    if (row.daily_skip_if_recorded && row.last_recorded_date && String(row.last_recorded_date).slice(0, 10) >= clock.date) return false;
    return true;
  });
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
