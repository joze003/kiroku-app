import { sortedEntries } from './model';
import type { Category, Entry, FieldDef } from './types';

/** Installed iOS Shortcut. The name is ASCII and has no spaces. */
export const DAYONE_SHORTCUT_NAME = 'pipinote';

/** New diary titles start with this. The person can edit the number or the whole title. */
export const DIARY_TITLE_PREFIX = 'せーくんへ日記。';

const QUEUE_KEY = 'hibi-dayone-queue';
const MARK_KEY = 'hibi-dayone-mark';

export function isDayOneCategory(category: { builtin?: string } | null | undefined): boolean {
  return category?.builtin === 'dayone';
}

export function diaryTitleField(category: Category): FieldDef | undefined {
  return (
    category.fields.find((field) => field.id === 'title' && field.type === 'text') ??
    category.fields.find((field) => field.label === '題名' && field.type === 'text') ??
    category.fields.find((field) => field.type === 'text')
  );
}

function diaryDateField(category: Category): FieldDef | undefined {
  return (
    category.fields.find((field) => field.id === 'at' && field.type === 'date') ??
    category.fields.find((field) => field.label === '日時' && field.type === 'date') ??
    category.fields.find((field) => field.type === 'date')
  );
}

function diaryBodyField(category: Category): FieldDef | undefined {
  return (
    category.fields.find((field) => field.id === 'body' && field.type === 'text') ??
    category.fields.find((field) => field.label === '内容' && field.type === 'text') ??
    category.fields.filter((field) => field.type === 'text')[1]
  );
}

function fieldText(entry: Entry, field: FieldDef | undefined): string {
  if (!field) return '';
  const value = entry.values[field.id];
  return typeof value === 'string' ? value : '';
}

/** Digits at the end of a saved title. Full-width digits count. There is no invented start. */
export function trailingTitleNumber(title: string): number | null {
  const normalized = title.normalize('NFKC').replace(/\u3000/g, ' ').trim();
  const match = /(\d+)$/.exec(normalized);
  if (!match?.[1]) return null;
  const number = Number(match[1]);
  if (!Number.isSafeInteger(number)) return null;
  return number;
}

/**
 * Default title for a new diary entry.
 * NNNN is the trailing number of the most recently saved numbered title in this
 * category, plus 1. A newer unnumbered title does not hide an older number.
 * When nothing in the category has a trailing number, the prefix is left as-is.
 */
export function nextDiaryTitle(entries: Entry[], category: Category): string {
  if (!isDayOneCategory(category)) return '';
  const field = diaryTitleField(category);
  if (!field) return DIARY_TITLE_PREFIX;
  let best: { savedAt: number; createdAt: number; number: number } | null = null;
  for (const entry of entries) {
    if (entry.categoryId !== category.id) continue;
    const raw = entry.values[field.id];
    if (typeof raw !== 'string') continue;
    const number = trailingTitleNumber(raw);
    if (number === null) continue;
    const savedAt = entry.updatedAt;
    const createdAt = entry.createdAt;
    const newer =
      !best ||
      savedAt > best.savedAt ||
      (savedAt === best.savedAt && createdAt > best.createdAt) ||
      (savedAt === best.savedAt && createdAt === best.createdAt && number > best.number);
    if (newer) best = { savedAt, createdAt, number };
  }
  if (!best) return DIARY_TITLE_PREFIX;
  return `${DIARY_TITLE_PREFIX}${best.number + 1}`;
}

/**
 * Local clock from the record's datetime field, with seconds.
 * This is not passed through Date, so it does not shift to UTC.
 */
export function dayOneDateStamp(value: string): string | null {
  const trimmed = value.trim();
  const withTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (withTime) {
    const seconds = withTime[6] ?? '00';
    return `${withTime[1]}-${withTime[2]}-${withTime[3]}T${withTime[4]}:${withTime[5]}:${seconds}`;
  }
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T00:00:00`;
  return null;
}

export interface DayOnePayload {
  title: string;
  date: string;
  body: string;
}

/**
 * Plain title and body. The installed shortcut adds `# title`, a blank line,
 * `---`, a blank line, and the body. Do not put that markdown in the JSON.
 * Returns null when the record has no written datetime.
 */
export function dayOnePayload(entry: Entry, category: Category): DayOnePayload | null {
  if (!isDayOneCategory(category)) return null;
  const date = dayOneDateStamp(fieldText(entry, diaryDateField(category)));
  if (!date) return null;
  const title = fieldText(entry, diaryTitleField(category)).replace(/[ \t]*\n[ \t]*/g, ' ').trim();
  const body = fieldText(entry, diaryBodyField(category));
  return { title, date, body };
}

export function dayOneShortcutUrl(payload: DayOnePayload): string {
  const text = encodeURIComponent(JSON.stringify({ title: payload.title, date: payload.date, body: payload.body }));
  return `shortcuts://run-shortcut?name=${DAYONE_SHORTCUT_NAME}&input=text&text=${text}`;
}

/** Opens the shortcut in the same turn as the tap. An await before this drops the iOS gesture. */
export function openDayOneShortcut(url: string): void {
  if (typeof window === 'undefined') return;
  window.location.assign(url);
}

export function dayOneBadgeHtml(linked: boolean): string {
  const label = linked ? '連携済み' : '未連携';
  const kind = linked ? 'is-linked' : 'is-unlinked';
  return `<span class="link-badge ${kind}" data-testid="dayone-badge">${label}</span>`;
}

export function dayOneStatusHtml(linked: boolean): string {
  if (linked) {
    return `<div class="dayone-status" data-testid="dayone-status">${dayOneBadgeHtml(true)}<button type="button" class="text-btn" data-testid="dayone-unlink">未連携に戻す</button></div>`;
  }
  return `<div class="dayone-status" data-testid="dayone-status">${dayOneBadgeHtml(false)}<p class="dayone-note">まだDay Oneに送っていないよ</p></div>`;
}

export interface DayOneSendPlan {
  next: Entry | null;
  pendingIds: string[];
}

/**
 * One record for this tap, in the order shown on screen (newest written datetime first).
 * The rest stay pending. Linked rows are not included. Nothing is dropped.
 */
export function dayOneSendPlan(entries: Entry[], category: Category, selectedIds: ReadonlySet<string>): DayOneSendPlan {
  const chosen = entries.filter(
    (entry) => entry.categoryId === category.id && selectedIds.has(entry.id) && entry.dayOneLinked !== true,
  );
  const ordered = sortedEntries([category], chosen);
  const next = ordered[0] ?? null;
  return { next, pendingIds: ordered.slice(1).map((entry) => entry.id) };
}

export interface DayOneQueue {
  categoryId: string;
  pendingIds: string[];
}

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

export function readDayOneQueue(): DayOneQueue | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(QUEUE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const row = parsed as { categoryId?: unknown; pendingIds?: unknown };
    if (typeof row.categoryId !== 'string' || !Array.isArray(row.pendingIds)) return null;
    const pendingIds = row.pendingIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (!pendingIds.length) return null;
    return { categoryId: row.categoryId, pendingIds };
  } catch {
    return null;
  }
}

export function writeDayOneQueue(queue: DayOneQueue | null): void {
  const store = storage();
  if (!store) return;
  try {
    if (!queue || !queue.pendingIds.length) store.removeItem(QUEUE_KEY);
    else store.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* the current record can still open the shortcut */
  }
}

export function rememberDayOneMark(entry: Entry): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(MARK_KEY, JSON.stringify(entry));
  } catch {
    /* IndexedDB is still asked to save the flag */
  }
}

export function peekDayOneMark(): Entry | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(MARK_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const row = parsed as Partial<Entry>;
    if (typeof row.id !== 'string' || typeof row.categoryId !== 'string') return null;
    if (!row.values || typeof row.values !== 'object') return null;
    return {
      id: row.id,
      categoryId: row.categoryId,
      createdAt: typeof row.createdAt === 'number' ? row.createdAt : Date.now(),
      updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : Date.now(),
      pinned: !!row.pinned,
      completed: row.completed === true || undefined,
      dayOneLinked: true,
      values: row.values,
      authorId: typeof row.authorId === 'string' ? row.authorId : undefined,
      authorName: typeof row.authorName === 'string' ? row.authorName : undefined,
    };
  } catch {
    return null;
  }
}

export function clearDayOneMark(id?: string): void {
  const store = storage();
  if (!store) return;
  try {
    if (id) {
      const pending = peekDayOneMark();
      if (pending && pending.id !== id) return;
    }
    store.removeItem(MARK_KEY);
  } catch {
    /* leaving the mark only retries the same save */
  }
}

export function linkedFlag(value: unknown): boolean | undefined {
  if (value === true) return true;
  if (value === false) return false;
  return undefined;
}
