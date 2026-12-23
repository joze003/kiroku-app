import { linkedFlag } from '../dayone';
import { normalizeNotify } from '../notify';
import type { Account, Category, Entry, FieldDef, FieldType, Value } from '../types';
import { openSyncPayload, sealSyncPayload } from './crypto';
import { mergeHousehold } from './merge';
import type { CipherRecord, MergeResult, PushOp, RemotePlain, SyncTransport, Tombstone } from './types';
import { SyncError } from './types';

const FIELD_TYPES = new Set<FieldType>(['text', 'number', 'rating', 'date', 'deadline', 'select', 'select-add', 'checkbox']);

export interface CycleInput {
  transport: SyncTransport;
  key: CryptoKey;
  selfId: string;
  categories: Category[];
  entries: Entry[];
  accounts?: Account[];
  tombstones: Tombstone[];
}

export interface CycleResult extends MergeResult {
  pushed: number;
  pushFailed: boolean;
}

function categoryFromPayload(value: Category, id: string, updatedAt: number): Category | null {
  if (!value || typeof value !== 'object' || typeof value.name !== 'string' || !Array.isArray(value.fields)) return null;
  const fields: FieldDef[] = [];
  for (const field of value.fields.slice(0, 24)) {
    if (!field || typeof field.id !== 'string' || typeof field.label !== 'string') continue;
    if (!FIELD_TYPES.has(field.type)) continue;
    const next: FieldDef = { id: field.id.slice(0, 80), label: field.label.slice(0, 40), type: field.type };
    if (field.required) next.required = true;
    if (field.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(next.type)) next.quick = true;
    if (typeof field.unit === 'string' && field.unit.trim()) next.unit = field.unit.trim().slice(0, 8);
    if (field.withTime && next.type === 'date') next.withTime = true;
    if (typeof field.placeholder === 'string' && field.placeholder.trim()) next.placeholder = field.placeholder.trim().slice(0, 40);
    if ((next.type === 'select' || next.type === 'select-add') && Array.isArray(field.options)) {
      next.options = field.options.map((option) => String(option).trim().slice(0, 40)).filter(Boolean).slice(0, 24);
      if (!next.options.length) continue;
    }
    fields.push(next);
  }
  if (!fields.length) fields.push({ id: 'memo', label: 'メモ', type: 'text' });
  let quickSeen = false;
  for (const field of fields) {
    if (!field.quick) continue;
    if (quickSeen) field.quick = false;
    quickSeen = true;
  }
  if (!fields.some((field) => field.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(field.type))) {
    const fallback = fields.find((field) => ['text', 'number', 'select', 'select-add', 'date'].includes(field.type));
    if (fallback) fallback.quick = true;
  }
  return {
    id,
    name: value.name.trim().slice(0, 40) || 'カテゴリ',
    icon: typeof value.icon === 'string' && value.icon ? value.icon.slice(0, 8) : '📝',
    color: typeof value.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.color) ? value.color : '#E07A5F',
    secret: !!value.secret,
    builtin: value.builtin ? String(value.builtin).slice(0, 40) : undefined,
    sort: typeof value.sort === 'number' && Number.isFinite(value.sort) ? value.sort : 0,
    fields,
    history: value.history === true || undefined,
    sharing: 'shared',
    updatedAt,
    notify: normalizeNotify(value.notify, !!value.secret),
  };
}

function accountFromPayload(value: Account, id: string, updatedAt: number): Account | null {
  if (!value || typeof value !== 'object' || typeof value.service !== 'string') return null;
  const service = value.service.trim().slice(0, 80);
  if (!service) return null;
  return {
    id,
    service,
    userId: typeof value.userId === 'string' ? value.userId.trim().slice(0, 320) : '',
    password: typeof value.password === 'string' ? value.password.slice(0, 1024) : '',
    url: typeof value.url === 'string' ? value.url.trim().slice(0, 2000) : '',
    note: typeof value.note === 'string' ? value.note.trim().slice(0, 4000) : '',
    createdAt: typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : updatedAt,
    updatedAt,
    shared: true,
  };
}

function entryFromPayload(value: Entry, id: string, updatedAt: number): Entry | null {
  if (!value || typeof value.categoryId !== 'string' || !value.categoryId) return null;
  const values: Record<string, Value> = {};
  if (value.values && typeof value.values === 'object') {
    for (const [key, raw] of Object.entries(value.values).slice(0, 40)) {
      if (typeof raw === 'string') {
        const text = raw.slice(0, 4000);
        if (text) values[key] = text;
      } else if (typeof raw === 'number' && Number.isFinite(raw)) values[key] = raw;
      else if (raw === true) values[key] = true;
      else if (Array.isArray(raw)) {
        const selected = raw.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 40)).filter(Boolean).slice(0, 24);
        if (selected.length) values[key] = selected;
      }
    }
  }
  const authorName = typeof value.authorName === 'string' ? value.authorName.trim().slice(0, 40) : '';
  return {
    id,
    categoryId: value.categoryId.slice(0, 80),
    createdAt: typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : updatedAt,
    updatedAt,
    pinned: !!value.pinned,
    completed: value.completed === true || undefined,
    dayOneLinked: linkedFlag(value.dayOneLinked),
    values,
    authorId: typeof value.authorId === 'string' ? value.authorId.slice(0, 80) : undefined,
    authorName: authorName || undefined,
  };
}

async function readRemote(row: CipherRecord, key: CryptoKey): Promise<RemotePlain | null> {
  if (row.deletedAt != null) {
    return {
      id: row.id,
      kind: row.kind,
      categoryId: null,
      updatedAt: row.deletedAt,
      deleted: true,
      authorId: row.authorId,
    };
  }
  try {
    const payload = await openSyncPayload(row.iv, row.ct, key);
    if (payload.kind === 'tombstone') {
      return { id: row.id, kind: row.kind, categoryId: null, updatedAt: row.updatedAt, deleted: true, authorId: row.authorId };
    }
    if (payload.kind === 'category') {
      const category = categoryFromPayload(payload.category, row.id, row.updatedAt);
      if (!category) return null;
      return { id: row.id, kind: 'category', categoryId: null, updatedAt: row.updatedAt, deleted: false, authorId: row.authorId, category };
    }
    if (payload.kind === 'account') {
      if (!payload.account) return null;
      const account = accountFromPayload(payload.account, row.id, row.updatedAt);
      if (!account) return null;
      return { id: row.id, kind: 'account', categoryId: null, updatedAt: row.updatedAt, deleted: false, authorId: row.authorId, account };
    }
    if (payload.kind !== 'entry') return null;
    const entry = entryFromPayload(payload.entry, row.id, row.updatedAt);
    if (!entry) return null;
    return {
      id: row.id,
      kind: 'entry',
      categoryId: entry.categoryId,
      updatedAt: row.updatedAt,
      deleted: false,
      authorId: row.authorId,
      entry,
    };
  } catch {
    return null;
  }
}

async function encryptOp(op: PushOp, merged: MergeResult, key: CryptoKey, selfId: string): Promise<CipherRecord> {
  if (op.op === 'delete') {
    const sealed = await sealSyncPayload({ v: 1, kind: 'tombstone' }, key);
    return {
      id: op.id,
      kind: op.kind,
      updatedAt: op.updatedAt,
      deletedAt: op.updatedAt,
      authorId: selfId,
      iv: sealed.iv,
      ct: sealed.ct,
    };
  }
  if (op.kind === 'category') {
    const category = merged.categories.find((item) => item.id === op.id);
    if (!category) throw new SyncError('missing', '共有するカテゴリが見つからない');
    const sealed = await sealSyncPayload({ v: 1, kind: 'category', category: { ...category, sharing: 'shared' } }, key);
    return { id: op.id, kind: 'category', updatedAt: op.updatedAt, deletedAt: null, authorId: selfId, iv: sealed.iv, ct: sealed.ct };
  }
  if (op.kind === 'account') {
    const account = merged.accounts.find((item) => item.id === op.id);
    if (!account) throw new SyncError('missing', '共有するアカウントが見つからない');
    const sealed = await sealSyncPayload({ v: 1, kind: 'account', account: { ...account, shared: true } }, key);
    return { id: op.id, kind: 'account', updatedAt: op.updatedAt, deletedAt: null, authorId: selfId, iv: sealed.iv, ct: sealed.ct };
  }
  const entry = merged.entries.find((item) => item.id === op.id);
  if (!entry) throw new SyncError('missing', '共有する記録が見つからない');
  const sealed = await sealSyncPayload({ v: 1, kind: 'entry', entry }, key);
  return {
    id: op.id,
    kind: 'entry',
    updatedAt: op.updatedAt,
    deletedAt: null,
    authorId: selfId,
    iv: sealed.iv,
    ct: sealed.ct,
  };
}

export async function runSyncCycle(input: CycleInput): Promise<CycleResult> {
  const remoteCipher = await input.transport.pullRecords();
  const remote: RemotePlain[] = [];
  let unread = 0;
  for (const row of remoteCipher) {
    const plain = await readRemote(row, input.key);
    if (!plain) unread += 1;
    else remote.push(plain);
  }
  if (remoteCipher.length > 0 && remote.length === 0) {
    throw new SyncError('passphrase', '合言葉が違うみたい。サーバーの記録を上書きしなかったよ');
  }
  if (unread > 0 && remote.length === 0) {
    throw new SyncError('passphrase', '合言葉が違うみたい。サーバーの記録を上書きしなかったよ');
  }
  const merged = mergeHousehold({
    categories: input.categories,
    entries: input.entries,
    accounts: input.accounts ?? [],
    tombstones: input.tombstones,
    remote,
  });
  const encrypted: CipherRecord[] = [];
  for (const op of merged.push) encrypted.push(await encryptOp(op, merged, input.key, input.selfId));
  if (encrypted.length) {
    try {
      await input.transport.pushRecords(encrypted);
    } catch {
      return { ...merged, pushed: 0, pushFailed: true };
    }
  }
  const pushedDeletes = new Set(merged.push.filter((op) => op.op === 'delete').map((op) => `${op.kind}:${op.id}`));
  return {
    ...merged,
    tombstones: merged.tombstones.filter((tomb) => !pushedDeletes.has(`${tomb.kind}:${tomb.id}`)),
    pushed: encrypted.length,
    pushFailed: false,
  };
}
