import { sanitizeAccount } from './accounts';
import { BackupFormatError, PassphraseError, openWithPassphrase, sealWithPassphrase } from './crypto';
import { linkedFlag } from './dayone';
import { normalizeStamp, resolveCategorySharing } from './model';
import { normalizeNotify } from './notify';
import type { Account, BackupPlain, Category, Entry, FieldDef, FieldType, Value } from './types';

const FIELD_TYPES = new Set<FieldType>(['text', 'number', 'rating', 'date', 'deadline', 'select', 'select-add', 'checkbox']);

function safeId(id: unknown, fallback: string): string {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return cleaned || fallback;
}

function clampMs(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(24 * 60 * 60 * 1000, Math.round(value)));
}

function normalizeField(raw: Partial<FieldDef>, index: number): FieldDef | null {
  if (!FIELD_TYPES.has(raw.type as FieldType)) return null;
  const label = String(raw.label ?? '').trim().slice(0, 40);
  if (!label) return null;
  const field: FieldDef = {
    id: safeId(raw.id, `field_${index}`),
    label,
    type: raw.type as FieldType,
  };
  if (raw.required) field.required = true;
  if (raw.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(field.type)) field.quick = true;
  if (typeof raw.unit === 'string' && raw.unit.trim()) field.unit = raw.unit.trim().slice(0, 8);
  if (raw.withTime && field.type === 'date') field.withTime = true;
  if (typeof raw.placeholder === 'string' && raw.placeholder.trim()) field.placeholder = raw.placeholder.trim().slice(0, 40);
  if ((field.type === 'select' || field.type === 'select-add') && Array.isArray(raw.options)) {
    field.options = raw.options.map((option) => String(option).trim().slice(0, 40)).filter(Boolean).slice(0, 24);
    if (!field.options.length) return null;
  }
  return field;
}

function normalizeCategory(raw: Partial<Category>, index: number): Category {
  const fields = Array.isArray(raw.fields)
    ? raw.fields.map((field, fieldIndex) => normalizeField(field ?? {}, fieldIndex)).filter((field): field is FieldDef => !!field).slice(0, 24)
    : [];
  if (!fields.length) fields.push({ id: 'memo', label: 'メモ', type: 'text' });
  const seen = new Set<string>();
  for (const field of fields) {
    while (seen.has(field.id)) field.id = `${field.id}_${seen.size}`;
    seen.add(field.id);
  }
  let quickSeen = false;
  for (const field of fields) {
    if (!field.quick) continue;
    if (quickSeen) field.quick = false;
    quickSeen = true;
  }
  if (!quickSeen) {
    const fallback = fields.find((field) => ['text', 'number', 'select', 'select-add', 'date'].includes(field.type));
    if (fallback) fallback.quick = true;
  }
  const id = safeId(raw.id, `cat_${index}`);
  const builtin = raw.builtin ? String(raw.builtin).slice(0, 40) : undefined;
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
  return {
    id,
    name: String(raw.name ?? '').trim().slice(0, 40) || 'カテゴリ',
    icon: String(raw.icon ?? '📝').slice(0, 8) || '📝',
    stamp: normalizeStamp(raw.stamp),
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#E07A5F',
    secret: !!raw.secret,
    builtin,
    sort: typeof raw.sort === 'number' && Number.isFinite(raw.sort) ? raw.sort : (index + 1) * 10,
    fields,
    history: raw.history === true || undefined,
    sharing: resolveCategorySharing({
      id,
      builtin,
      sharing: raw.sharing === 'private' ? 'private' : raw.sharing === 'shared' ? 'shared' : undefined,
      updatedAt,
    }),
    updatedAt,
    notify: normalizeNotify(raw.notify, !!raw.secret),
  };
}

function normalizeValue(value: unknown): Value | undefined {
  if (typeof value === 'string') {
    const trimmed = value.slice(0, 4000);
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const selected = value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 40)).filter(Boolean).slice(0, 24);
    return selected.length ? selected : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value ? true : undefined;
  return undefined;
}

function normalizeEntry(raw: Partial<Entry>, index: number): Entry | null {
  if (!raw || typeof raw.categoryId !== 'string') return null;
  const values: Record<string, Value> = {};
  if (raw.values && typeof raw.values === 'object') {
    for (const [key, value] of Object.entries(raw.values).slice(0, 40)) {
      const id = safeId(key, '');
      const normalized = normalizeValue(value);
      if (!id || normalized === undefined) continue;
      values[id] = normalized;
    }
  }
  const now = Date.now();
  return {
    id: safeId(raw.id, `entry_${index}`),
    categoryId: safeId(raw.categoryId, ''),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    pinned: !!raw.pinned,
    completed: raw.completed === true || undefined,
    dayOneLinked: linkedFlag(raw.dayOneLinked),
    values,
    authorId: typeof raw.authorId === 'string' && raw.authorId.trim() ? raw.authorId.trim().slice(0, 80) : undefined,
    authorName: typeof raw.authorName === 'string' && raw.authorName.trim() ? raw.authorName.trim().slice(0, 40) : undefined,
  };
}

export function normalizeBackup(raw: unknown): BackupPlain {
  if (!raw || typeof raw !== 'object') throw new BackupFormatError();
  const data = raw as Partial<BackupPlain>;
  if (data.magic !== 'hibi-note' || data.v !== 1) throw new BackupFormatError();
  if (!Array.isArray(data.categories) || !Array.isArray(data.entries)) throw new BackupFormatError();
  const categories = data.categories.map((category, index) => normalizeCategory(category ?? {}, index));
  const ids = new Set<string>();
  for (const category of categories) {
    if (ids.has(category.id)) throw new BackupFormatError();
    ids.add(category.id);
  }
  const entries: Entry[] = [];
  const entryIds = new Set<string>();
  data.entries.forEach((entry, index) => {
    const normalized = normalizeEntry(entry ?? {}, index);
    if (!normalized || !ids.has(normalized.categoryId) || entryIds.has(normalized.id)) return;
    entryIds.add(normalized.id);
    entries.push(normalized);
  });
  const plain: BackupPlain = {
    magic: 'hibi-note',
    v: 1,
    exportedAt: typeof data.exportedAt === 'number' ? data.exportedAt : Date.now(),
    prefs: {
      idleMs: clampMs(data.prefs?.idleMs, 60_000),
      hideLockMs: clampMs(data.prefs?.hideLockMs, 0),
    },
    categories,
    entries,
  };
  if (Object.prototype.hasOwnProperty.call(data, 'accounts')) {
    if (!Array.isArray(data.accounts)) throw new BackupFormatError();
    const accounts: Account[] = [];
    const accountIds = new Set<string>();
    data.accounts.slice(0, 400).forEach((account, index) => {
      const normalized = sanitizeAccount(account, index);
      if (!normalized || accountIds.has(normalized.id)) return;
      accountIds.add(normalized.id);
      accounts.push(normalized);
    });
    plain.accounts = accounts;
  }
  return plain;
}

export async function sealBackup(data: BackupPlain, passphrase: string): Promise<string> {
  return sealWithPassphrase(data, passphrase);
}

export async function openBackup(serialized: string, passphrase: string): Promise<BackupPlain> {
  const raw = await openWithPassphrase<unknown>(serialized, passphrase);
  return normalizeBackup(raw);
}

export function explainBackupError(error: unknown): string {
  if (error instanceof PassphraseError) return 'あいことばが違うみたい';
  if (error instanceof BackupFormatError) return 'ファイルの形がちがうみたい';
  if (error instanceof Error && error.message === 'short') return 'あいことばは8文字以上にしてね';
  if (error instanceof Error && error.message === 'missing backup') return 'バックアップの読み込みが切れたよ';
  return 'うまくいかなかった。もう一度ためしてね';
}
