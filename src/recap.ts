import { dayKey, formatDayHeading, isPasswordField, occurredAt, pad, todayISO } from './model';
import { stampFor } from './present';
import type { Category, Entry, FieldDef, Value } from './types';

export interface RecapSpan {
  kind: 'month' | 'year';
  year: number;
  /** 0-11. Unused when kind is year. */
  month: number;
}

export interface RecapCategory {
  id: string;
  name: string;
  stamp: string;
  color: string;
  count: number;
}

export interface RecapHighlight {
  label: string;
  value: string;
}

export interface Recap {
  title: string;
  total: number;
  previousTotal: number;
  activeDays: number;
  longestStreak: number;
  busiestDay: { label: string; count: number } | null;
  topCategory: { name: string; count: number } | null;
  categories: RecapCategory[];
  rating: { average: number; count: number } | null;
  highlights: RecapHighlight[];
  /** Secret categories were left out. Their names and values are not in this recap. */
  secretsOmitted: boolean;
  compareText: string;
}

export function isAccountCategory(category: Pick<Category, 'id' | 'builtin'>): boolean {
  return category.builtin === 'accounts' || category.id === 'cat_accounts';
}

export function currentSpan(now = new Date()): RecapSpan {
  return { kind: 'month', year: now.getFullYear(), month: now.getMonth() };
}

export function spanLabel(span: RecapSpan): string {
  return span.kind === 'year' ? `${span.year}年` : `${span.year}年${span.month + 1}月`;
}

export function isCurrentSpan(span: RecapSpan, now = new Date()): boolean {
  if (span.kind === 'year') return span.year >= now.getFullYear();
  const cursor = new Date(span.year, span.month, 1).getTime();
  const cap = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return cursor >= cap;
}

/** Move by one month or year, and never past the current period. */
export function shiftSpan(span: RecapSpan, delta: number, now = new Date()): RecapSpan {
  const date = span.kind === 'year' ? new Date(span.year + delta, 0, 1) : new Date(span.year, span.month + delta, 1);
  const cap = span.kind === 'year' ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const picked = date.getTime() > cap.getTime() ? cap : date;
  return { kind: span.kind, year: picked.getFullYear(), month: picked.getMonth() };
}

export function previousSpan(span: RecapSpan): RecapSpan {
  if (span.kind === 'year') return { kind: 'year', year: span.year - 1, month: 0 };
  if (span.month === 0) return { kind: 'month', year: span.year - 1, month: 11 };
  return { kind: 'month', year: span.year, month: span.month - 1 };
}

export function compareText(kind: RecapSpan['kind'], delta: number): string {
  const prev = kind === 'month' ? '前の月' : '前の年';
  if (delta === 0) return `${prev}と同じ`;
  if (delta > 0) return `${prev}より ${delta}件多い`;
  return `${prev}より ${-delta}件少ない`;
}

export function buildRecap(
  categories: Category[],
  entries: Entry[],
  span: RecapSpan,
  options?: { hideSecrets?: boolean },
): Recap {
  const hideSecrets = options?.hideSecrets === true;
  const allowed = categories.filter((category) => {
    if (isAccountCategory(category)) return false;
    if (hideSecrets && category.secret) return false;
    return true;
  });
  const byId = new Map(allowed.map((category) => [category.id, category]));
  const secretIds = new Set(categories.filter((category) => category.secret && !isAccountCategory(category)).map((category) => category.id));
  const { start, end } = rangeOf(span);
  const inSpan = (entry: Entry, category: Category) => {
    const when = occurredAt(entry, category);
    return when >= start && when < end;
  };
  const picked = entries.filter((entry) => {
    const category = byId.get(entry.categoryId);
    return category ? inSpan(entry, category) : false;
  });
  const secretsOmitted = hideSecrets && entries.some((entry) => {
    if (!secretIds.has(entry.categoryId)) return false;
    const category = categories.find((item) => item.id === entry.categoryId);
    return category ? inSpan(entry, category) : false;
  });
  const previous = countIn(categories, entries, previousSpan(span), hideSecrets);
  const dayCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();
  for (const entry of picked) {
    const category = byId.get(entry.categoryId);
    if (!category) continue;
    const key = dayKey(occurredAt(entry, category));
    dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
    categoryCounts.set(category.id, (categoryCounts.get(category.id) ?? 0) + 1);
  }
  const rows = [...categoryCounts.entries()]
    .map(([id, count]) => {
      const category = byId.get(id)!;
      return { id, name: category.name, stamp: stampFor(category), color: category.color, count, sort: category.sort };
    })
    .sort((a, b) => b.count - a.count || a.sort - b.sort || a.name.localeCompare(b.name, 'ja'));
  let busiest: { key: string; count: number } | null = null;
  for (const [key, count] of dayCounts) {
    if (!busiest || count > busiest.count || (count === busiest.count && key > busiest.key)) busiest = { key, count };
  }
  const rating = ratingOf(allowed, picked);
  return {
    title: spanLabel(span),
    total: picked.length,
    previousTotal: previous,
    activeDays: dayCounts.size,
    longestStreak: longestStreak(dayCounts.keys()),
    busiestDay: busiest ? { label: headingForKey(busiest.key), count: busiest.count } : null,
    topCategory: rows[0] ? { name: rows[0].name, count: rows[0].count } : null,
    categories: rows.map((row) => ({ id: row.id, name: row.name, stamp: row.stamp, color: row.color, count: row.count })),
    rating,
    highlights: highlightsOf(allowed, picked),
    secretsOmitted,
    compareText: compareText(span.kind, picked.length - previous),
  };
}

function countIn(categories: Category[], entries: Entry[], span: RecapSpan, hideSecrets: boolean): number {
  const allowed = new Map(
    categories
      .filter((category) => !isAccountCategory(category) && !(hideSecrets && category.secret))
      .map((category) => [category.id, category]),
  );
  const { start, end } = rangeOf(span);
  let count = 0;
  for (const entry of entries) {
    const category = allowed.get(entry.categoryId);
    if (!category) continue;
    const when = occurredAt(entry, category);
    if (when >= start && when < end) count += 1;
  }
  return count;
}

function rangeOf(span: RecapSpan): { start: number; end: number } {
  if (span.kind === 'year') return { start: new Date(span.year, 0, 1).getTime(), end: new Date(span.year + 1, 0, 1).getTime() };
  return { start: new Date(span.year, span.month, 1).getTime(), end: new Date(span.year, span.month + 1, 1).getTime() };
}

function headingForKey(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  return formatDayHeading(new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1).getTime());
}

function longestStreak(keys: Iterable<string>): number {
  const days = [...new Set(keys)].sort();
  let best = 0;
  let run = 0;
  let prev = '';
  for (const day of days) {
    run = prev && nextDay(prev) === day ? run + 1 : 1;
    prev = day;
    if (run > best) best = run;
  }
  return best;
}

function nextDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  date.setDate(date.getDate() + 1);
  return todayISO(date);
}

function ratingOf(categories: Category[], entries: Entry[]): { average: number; count: number } | null {
  const byId = new Map(categories.map((category) => [category.id, category]));
  let sum = 0;
  let count = 0;
  for (const entry of entries) {
    const category = byId.get(entry.categoryId);
    if (!category) continue;
    for (const field of category.fields) {
      if (field.type !== 'rating') continue;
      const value = entry.values[field.id];
      if (typeof value !== 'number' || value <= 0) continue;
      sum += value;
      count += 1;
    }
  }
  if (!count) return null;
  return { average: Math.round((sum / count) * 10) / 10, count };
}

function highlightsOf(categories: Category[], entries: Entry[]): RecapHighlight[] {
  const highlights: RecapHighlight[] = [];
  const grouped = new Map<string, Entry[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.categoryId) ?? [];
    list.push(entry);
    grouped.set(entry.categoryId, list);
  }
  const ordered = [...categories].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ja'));
  for (const category of ordered) {
    const own = grouped.get(category.id) ?? [];
    if (!own.length) continue;
    for (const field of category.fields) {
      if (field.type !== 'number') continue;
      const sum = own.reduce((total, entry) => total + (typeof entry.values[field.id] === 'number' ? (entry.values[field.id] as number) : 0), 0);
      if (!sum) continue;
      highlights.push({ label: `${category.name}・${field.label}`, value: `${trimNumber(sum)}${field.unit ?? ''}` });
    }
  }
  for (const category of ordered) {
    const own = grouped.get(category.id) ?? [];
    for (const field of category.fields) {
      if (field.type !== 'select' && field.type !== 'select-add') continue;
      const top = topText(own, field);
      if (!top || top.count < 2) continue;
      highlights.push({ label: `${category.name}・${field.label}`, value: `${top.label} ${top.count}` });
    }
  }
  for (const category of ordered) {
    const own = grouped.get(category.id) ?? [];
    for (const field of category.fields) {
      if (field.type !== 'text' || isPasswordField(field) || isMemo(field)) continue;
      const top = topText(own, field);
      if (!top || top.count < 2 || [...top.label].length > 20) continue;
      highlights.push({ label: `${category.name}・${field.label}`, value: `${top.label} ${top.count}` });
    }
  }
  return highlights.slice(0, 4);
}

function isMemo(field: FieldDef): boolean {
  return field.id === 'memo' || field.label === 'メモ';
}

function topText(entries: Entry[], field: FieldDef): { label: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const text of textsOf(entry.values[field.id])) counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  let best: { label: string; count: number } | null = null;
  for (const [label, count] of counts) {
    if (!best || count > best.count || (count === best.count && label.localeCompare(best.label, 'ja') < 0)) best = { label, count };
  }
  return best;
}

function textsOf(value: Value | undefined): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean);
  return [];
}

function trimNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

export function recapFileName(span: RecapSpan): string {
  if (span.kind === 'year') return `pipinote-${span.year}.png`;
  return `pipinote-${span.year}-${pad(span.month + 1)}.png`;
}
