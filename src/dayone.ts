import { esc } from './html';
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

function shortcutUrl(json: string): string {
  return `shortcuts://run-shortcut?name=${DAYONE_SHORTCUT_NAME}&input=text&text=${encodeURIComponent(json)}`;
}

/** One JSON object. The edit screen keeps this shape so the installed shortcut still accepts a single send. */
export function dayOneShortcutUrl(payload: DayOnePayload): string {
  return shortcutUrl(JSON.stringify({ title: payload.title, date: payload.date, body: payload.body }));
}

/**
 * One JSON array, in the order given. A single selected record is still an array.
 * The shortcut adds the heading and the rule for each item.
 */
export function dayOneBulkShortcutUrl(payloads: readonly DayOnePayload[]): string {
  const rows = payloads.map((payload) => ({ title: payload.title, date: payload.date, body: payload.body }));
  return shortcutUrl(JSON.stringify(rows));
}

export const DAYONE_SHORTCUT_DOWNLOAD_LABEL = 'pipinoteショートカットをダウンロード';

export const DAYONE_SHORTCUT_DOWNLOAD_NOTE =
  '古い pipinote があるときは消してから追加してね。名前が pipinote 2 になったら pipinote に直してね。';

/** Path of the signed shortcut. BASE_URL keeps the link working under /kiroku-app/. */
export function dayOneShortcutFileUrl(base = import.meta.env.BASE_URL || '/'): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}pipinote.shortcut`;
}

/** A quiet link. The send button stays the primary action. */
export function dayOneShortcutDownloadHtml(base = import.meta.env.BASE_URL || '/'): string {
  const href = esc(dayOneShortcutFileUrl(base));
  return `<div class="dayone-download"><a class="dayone-download-link" data-testid="dayone-shortcut-download" href="${href}">${esc(DAYONE_SHORTCUT_DOWNLOAD_LABEL)}</a><p class="dayone-download-note">${esc(DAYONE_SHORTCUT_DOWNLOAD_NOTE)}</p></div>`;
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

export interface DayOneBulkSend {
  /** Newest written datetime first. Only records the shortcut will receive. */
  payloads: DayOnePayload[];
  /** Same records as payloads, already flagged 連携済み. Skipped rows are not here. */
  linked: Entry[];
  /** Selected unlinked records that have no written datetime. */
  skipped: Entry[];
}

/**
 * Every selected unlinked record that has a written datetime, in the order shown
 * on screen (newest written datetime first). A row with no datetime is skipped.
 * Already linked rows are left out. Nothing else is dropped.
 */
export function dayOneBulkSend(
  entries: Entry[],
  category: Category,
  selectedIds: ReadonlySet<string>,
  now = Date.now(),
): DayOneBulkSend {
  const chosen = entries.filter(
    (entry) => entry.categoryId === category.id && selectedIds.has(entry.id) && entry.dayOneLinked !== true,
  );
  const payloads: DayOnePayload[] = [];
  const linked: Entry[] = [];
  const skipped: Entry[] = [];
  for (const entry of sortedEntries([category], chosen)) {
    const payload = dayOnePayload(entry, category);
    if (!payload) {
      skipped.push(entry);
      continue;
    }
    payloads.push(payload);
    linked.push({ ...entry, updatedAt: now, dayOneLinked: true, values: { ...entry.values } });
  }
  return { payloads, linked, skipped };
}

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Drop a leftover one-at-a-time queue. Bulk send no longer reads it. */
export function discardDayOneQueue(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(QUEUE_KEY);
  } catch {
    /* a leftover queue is ignored */
  }
}

function markFromUnknown(parsed: unknown): Entry | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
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
}

/** Remember every record handed to the shortcut, so a save interrupted by the shortcut can finish later. */
export function rememberDayOneMarks(entries: readonly Entry[]): void {
  const store = storage();
  if (!store) return;
  try {
    if (!entries.length) store.removeItem(MARK_KEY);
    else store.setItem(MARK_KEY, JSON.stringify(entries));
  } catch {
    /* IndexedDB is still asked to save the flag */
  }
}

export function rememberDayOneMark(entry: Entry): void {
  rememberDayOneMarks([entry]);
}

/** Pending marks. A single object left by an older send is still read. */
export function peekDayOneMarks(): Entry[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(MARK_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows.map(markFromUnknown).filter((entry): entry is Entry => entry !== null);
  } catch {
    return [];
  }
}

export function clearDayOneMark(id?: string): void {
  const store = storage();
  if (!store) return;
  try {
    if (!id) {
      store.removeItem(MARK_KEY);
      return;
    }
    const rest = peekDayOneMarks().filter((entry) => entry.id !== id);
    if (!rest.length) store.removeItem(MARK_KEY);
    else store.setItem(MARK_KEY, JSON.stringify(rest));
  } catch {
    /* leaving the mark only retries the same save */
  }
}

export function linkedFlag(value: unknown): boolean | undefined {
  if (value === true) return true;
  if (value === false) return false;
  return undefined;
}
