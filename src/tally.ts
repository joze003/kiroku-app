import { dayKey, occurredAt, todayISO } from './model';
import { isAccountCategory } from './recap';
import type { Category, Entry } from './types';

export interface EntryTally {
  /** Every visible record, except the account vault. */
  total: number;
  /** Visible records whose day falls in the current calendar month. */
  month: number;
  /**
   * Current run of days with at least one visible record, walking backward from today.
   * If today is still empty, yesterday can keep the run going.
   * Hidden secrets are left out, so a secret-only day does not keep the run alive.
   */
  streak: number;
}

export function formatTallyDigits(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return String(n).padStart(4, '0');
}

/**
 * Counts for the Eva home strip. Account-vault rows are never included.
 * Pass hideSecrets when シークレット is concealed; those categories drop out of every figure.
 */
export function entryTally(
  categories: Category[],
  entries: Entry[],
  now = new Date(),
  options?: { hideSecrets?: boolean },
): EntryTally {
  const hideSecrets = options?.hideSecrets === true;
  const allowed = new Map<string, Category>();
  for (const category of categories) {
    if (isAccountCategory(category)) continue;
    if (hideSecrets && category.secret) continue;
    allowed.set(category.id, category);
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const days = new Set<string>();
  let total = 0;
  let month = 0;
  for (const entry of entries) {
    const category = allowed.get(entry.categoryId);
    if (!category) continue;
    const when = occurredAt(entry, category);
    if (!Number.isFinite(when)) continue;
    total += 1;
    days.add(dayKey(when));
    if (when >= monthStart && when < monthEnd) month += 1;
  }
  return { total, month, streak: currentStreak(days, now) };
}

function currentStreak(days: Set<string>, now: Date): number {
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(todayISO(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(todayISO(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
