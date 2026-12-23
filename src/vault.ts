import { decryptJson, encryptJson } from './crypto';
import { linkedFlag } from './dayone';
import { normalizeStamp, resolveCategorySharing } from './model';
import { normalizeNotify } from './notify';
import type { Account, Category, CategoryNotify, Entry, FieldDef, StoredAccount, StoredCategory, StoredEntry } from './types';

interface SecretCategoryPayload {
  name: string;
  icon: string;
  stamp?: string;
  color: string;
  fields: FieldDef[];
  history?: boolean;
  builtin?: string;
  notify?: CategoryNotify;
}

interface SecretEntryPayload {
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  completed?: boolean;
  values: Record<string, Entry['values'][string]>;
  authorId?: string;
  authorName?: string;
  dayOneLinked?: boolean;
}

function sharingOf(stored: {
  id: string;
  builtin?: string;
  sharing?: 'shared' | 'private';
  updatedAt?: number;
}): 'shared' | 'private' {
  return resolveCategorySharing(stored);
}

function updatedOf(stored: { updatedAt?: number }): number {
  return typeof stored.updatedAt === 'number' && Number.isFinite(stored.updatedAt) ? stored.updatedAt : 0;
}

export function categoryToStored(cat: Category): StoredCategory {
  return {
    id: cat.id,
    secret: false,
    sort: cat.sort,
    builtin: cat.builtin,
    name: cat.name,
    icon: cat.icon,
    stamp: normalizeStamp(cat.stamp),
    color: cat.color,
    fields: cat.fields,
    history: cat.history === true || undefined,
    sharing: resolveCategorySharing(cat),
    updatedAt: cat.updatedAt ?? 0,
    notify: normalizeNotify(cat.notify, false),
  };
}

export async function encryptCategory(cat: Category, key: CryptoKey): Promise<StoredCategory> {
  const payload: SecretCategoryPayload = {
    name: cat.name,
    icon: cat.icon,
    stamp: normalizeStamp(cat.stamp),
    color: cat.color,
    fields: cat.fields,
    history: cat.history === true || undefined,
    builtin: cat.builtin,
    notify: normalizeNotify(cat.notify, true),
  };
  const sealed = await encryptJson(payload, key);
  return {
    id: cat.id,
    secret: true,
    sort: cat.sort,
    sharing: resolveCategorySharing(cat),
    updatedAt: cat.updatedAt ?? 0,
    iv: sealed.iv,
    ct: sealed.ct,
  };
}

export async function decryptCategory(stored: StoredCategory, key: CryptoKey | null): Promise<Category> {
  if (!stored.secret) {
    return {
      id: stored.id,
      name: stored.name || 'カテゴリ',
      icon: stored.icon || '📝',
      stamp: normalizeStamp(stored.stamp),
      color: stored.color || '#E07A5F',
      secret: false,
      builtin: stored.builtin,
      sort: stored.sort,
      fields: stored.fields ?? [],
      history: stored.history === true || undefined,
      sharing: sharingOf({ ...stored, updatedAt: updatedOf(stored) }),
      updatedAt: updatedOf(stored),
      notify: normalizeNotify(stored.notify, false),
    };
  }
  if (!key || !stored.iv || !stored.ct) throw new Error('locked');
  const payload = await decryptJson<SecretCategoryPayload>(stored.iv, stored.ct, key);
  return {
    id: stored.id,
    name: payload.name,
    icon: payload.icon,
    stamp: normalizeStamp(payload.stamp),
    color: payload.color,
    secret: true,
    builtin: payload.builtin,
    sort: stored.sort,
    fields: payload.fields ?? [],
    history: payload.history === true || undefined,
    sharing: sharingOf({
      id: stored.id,
      builtin: payload.builtin,
      sharing: stored.sharing,
      updatedAt: updatedOf(stored),
    }),
    updatedAt: updatedOf(stored),
    notify: normalizeNotify(payload.notify, true),
  };
}

export function entryToStored(entry: Entry): StoredEntry {
  return {
    id: entry.id,
    categoryId: entry.categoryId,
    secret: false,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    pinned: entry.pinned,
    values: entry.values,
    authorId: entry.authorId,
    authorName: entry.authorName,
    completed: entry.completed === true || undefined,
    dayOneLinked: linkedFlag(entry.dayOneLinked),
  };
}

export async function encryptEntry(entry: Entry, key: CryptoKey): Promise<StoredEntry> {
  const payload: SecretEntryPayload = {
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    pinned: entry.pinned,
    completed: entry.completed,
    values: entry.values,
    authorId: entry.authorId,
    authorName: entry.authorName,
    dayOneLinked: linkedFlag(entry.dayOneLinked),
  };
  const sealed = await encryptJson(payload, key);
  return {
    id: entry.id,
    categoryId: entry.categoryId,
    secret: true,
    createdAt: 0,
    updatedAt: 0,
    iv: sealed.iv,
    ct: sealed.ct,
  };
}

export async function decryptEntry(stored: StoredEntry, key: CryptoKey | null): Promise<Entry> {
  if (!stored.secret) {
    return {
      id: stored.id,
      categoryId: stored.categoryId,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      pinned: !!stored.pinned,
      completed: stored.completed === true || undefined,
      values: stored.values ?? {},
      authorId: stored.authorId,
      authorName: stored.authorName,
      dayOneLinked: linkedFlag(stored.dayOneLinked),
    };
  }
  if (!key || !stored.iv || !stored.ct) throw new Error('locked');
  const payload = await decryptJson<SecretEntryPayload>(stored.iv, stored.ct, key);
  return {
    id: stored.id,
    categoryId: stored.categoryId,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
    pinned: !!payload.pinned,
    completed: payload.completed === true || undefined,
    values: payload.values ?? {},
    authorId: payload.authorId,
    authorName: payload.authorName,
    dayOneLinked: linkedFlag(payload.dayOneLinked),
  };
}

interface AccountPayload {
  service: string;
  userId: string;
  password: string;
  url: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  shared?: boolean;
}

export async function encryptAccount(account: Account, key: CryptoKey): Promise<StoredAccount> {
  const payload: AccountPayload = {
    service: account.service,
    userId: account.userId,
    password: account.password,
    url: account.url,
    note: account.note,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    shared: account.shared === true,
  };
  const sealed = await encryptJson(payload, key);
  return { id: account.id, iv: sealed.iv, ct: sealed.ct };
}

export async function decryptAccount(stored: StoredAccount, key: CryptoKey): Promise<Account> {
  if (!key || !stored.iv || !stored.ct) throw new Error('locked');
  const payload = await decryptJson<AccountPayload>(stored.iv, stored.ct, key);
  return {
    id: stored.id,
    service: payload.service,
    userId: payload.userId ?? '',
    password: payload.password ?? '',
    url: payload.url ?? '',
    note: payload.note ?? '',
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
    shared: payload.shared === true,
  };
}

export async function sealAccounts(accounts: Account[], key: CryptoKey): Promise<StoredAccount[]> {
  const stored: StoredAccount[] = [];
  for (const account of accounts) stored.push(await encryptAccount(account, key));
  return stored;
}

export async function materialize(
  categories: Category[],
  entries: Entry[],
  key: CryptoKey,
): Promise<{ categories: StoredCategory[]; entries: StoredEntry[] }> {
  const secretIds = new Set(categories.filter((cat) => cat.secret).map((cat) => cat.id));
  const storedCategories: StoredCategory[] = [];
  for (const cat of categories) {
    storedCategories.push(cat.secret ? await encryptCategory(cat, key) : categoryToStored(cat));
  }
  const storedEntries: StoredEntry[] = [];
  for (const entry of entries) {
    if (!categories.some((cat) => cat.id === entry.categoryId)) continue;
    storedEntries.push(secretIds.has(entry.categoryId) ? await encryptEntry(entry, key) : entryToStored(entry));
  }
  return { categories: storedCategories, entries: storedEntries };
}
