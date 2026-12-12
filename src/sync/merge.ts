import { isSharedCategory, resolveCategorySharing } from '../model';
import type { Account, Category, Entry } from '../types';
import type { MergeInput, MergeResult, PushOp, Tombstone } from './types';

export { isSharedCategory };

interface Rank {
  updatedAt: number;
  deleted: boolean;
}

export function isSharedAccount(account: { shared?: boolean } | undefined): boolean {
  return account?.shared === true;
}

function timeOf(category: Category): number {
  return category.updatedAt ?? 0;
}

/** A later edit wins. A delete wins over an edit with the same timestamp. */
function beats(next: Rank, prev: Rank): boolean {
  if (next.updatedAt !== prev.updatedAt) return next.updatedAt > prev.updatedAt;
  return next.deleted && !prev.deleted;
}

function cloneCategory(category: Category): Category {
  return {
    ...category,
    sharing: resolveCategorySharing(category),
    fields: category.fields.map((field) => ({ ...field, options: field.options ? [...field.options] : undefined })),
  };
}

function cloneEntry(entry: Entry): Entry {
  return { ...entry, values: { ...entry.values } };
}

function cloneAccount(account: Account): Account {
  return { ...account, shared: account.shared === true };
}

function tombKey(kind: Tombstone['kind'], id: string): string {
  return `${kind}:${id}`;
}

/**
 * Last-write-wins per category and per entry.
 * Categories marked 自分だけ stay on this device and are neither applied from
 * the server nor uploaded. A missing sharing field is shared. Tombstones cover offline deletes.
 */
export function mergeHousehold(input: MergeInput): MergeResult {
  const categories = new Map<string, Category>();
  for (const category of input.categories) categories.set(category.id, cloneCategory(category));
  const entries = new Map<string, Entry>();
  for (const entry of input.entries) entries.set(entry.id, cloneEntry(entry));
  const accounts = new Map<string, Account>();
  for (const account of input.accounts ?? []) accounts.set(account.id, cloneAccount(account));
  const tombstones = new Map<string, Tombstone>();
  for (const tomb of input.tombstones) tombstones.set(tombKey(tomb.kind, tomb.id), { ...tomb });

  const upsertCategories = new Set<string>();
  const upsertEntries = new Set<string>();
  const upsertAccounts = new Set<string>();
  const deleteCategories = new Set<string>();
  const deleteEntries = new Set<string>();
  const deleteAccounts = new Set<string>();

  const remoteCategories = input.remote.filter((row) => row.kind === 'category').sort((a, b) => a.updatedAt - b.updatedAt);
  const remoteEntries = input.remote.filter((row) => row.kind === 'entry').sort((a, b) => a.updatedAt - b.updatedAt);
  const remoteAccounts = input.remote.filter((row) => row.kind === 'account').sort((a, b) => a.updatedAt - b.updatedAt);

  const dropTombstone = (kind: Tombstone['kind'], id: string) => {
    tombstones.delete(tombKey(kind, id));
  };

  const tombstoneHolds = (kind: Tombstone['kind'], id: string, remoteRank: Rank): boolean => {
    const tomb = tombstones.get(tombKey(kind, id));
    if (!tomb) return false;
    return !beats(remoteRank, { updatedAt: tomb.updatedAt, deleted: true });
  };

  for (const remote of remoteCategories) {
    const local = categories.get(remote.id);
    if (local && !isSharedCategory(local)) continue;
    const remoteRank = { updatedAt: remote.updatedAt, deleted: remote.deleted };
    if (tombstoneHolds('category', remote.id, remoteRank)) continue;

    if (remote.deleted) {
      if (!local) {
        dropTombstone('category', remote.id);
        continue;
      }
      if (beats({ updatedAt: timeOf(local), deleted: false }, remoteRank)) continue;
      const newerEntries = [...entries.values()].filter((entry) => entry.categoryId === remote.id && entry.updatedAt > remote.updatedAt);
      if (newerEntries.length) {
        local.updatedAt = Math.max(timeOf(local), ...newerEntries.map((entry) => entry.updatedAt));
        upsertCategories.add(local.id);
        for (const entry of [...entries.values()]) {
          if (entry.categoryId === remote.id && entry.updatedAt <= remote.updatedAt) {
            entries.delete(entry.id);
            deleteEntries.add(entry.id);
          }
        }
        continue;
      }
      categories.delete(remote.id);
      deleteCategories.add(remote.id);
      for (const entry of [...entries.values()]) {
        if (entry.categoryId !== remote.id) continue;
        entries.delete(entry.id);
        deleteEntries.add(entry.id);
      }
      continue;
    }

    if (!remote.category || remote.category.sharing === 'private') continue;
    const incoming = cloneCategory(remote.category);
    incoming.id = remote.id;
    incoming.sharing = 'shared';
    incoming.updatedAt = remote.updatedAt;
    if (!local) {
      categories.set(incoming.id, incoming);
      upsertCategories.add(incoming.id);
      dropTombstone('category', remote.id);
      continue;
    }
    if (beats(remoteRank, { updatedAt: timeOf(local), deleted: false })) {
      categories.set(incoming.id, incoming);
      upsertCategories.add(incoming.id);
      dropTombstone('category', remote.id);
    }
  }

  for (const remote of remoteEntries) {
    const hintedCategory = remote.categoryId || remote.entry?.categoryId || null;
    if (hintedCategory) {
      const known = categories.get(hintedCategory);
      if (known && !isSharedCategory(known)) continue;
    }
    const remoteRank = { updatedAt: remote.updatedAt, deleted: remote.deleted };
    if (tombstoneHolds('entry', remote.id, remoteRank)) continue;

    if (remote.deleted) {
      const local = entries.get(remote.id);
      if (!local) {
        dropTombstone('entry', remote.id);
        continue;
      }
      const category = categories.get(local.categoryId);
      if (category && !isSharedCategory(category)) continue;
      if (!category) continue;
      if (beats({ updatedAt: local.updatedAt, deleted: false }, remoteRank)) continue;
      entries.delete(remote.id);
      deleteEntries.add(remote.id);
      continue;
    }

    if (!remote.entry) continue;
    const incoming = cloneEntry(remote.entry);
    incoming.id = remote.id;
    incoming.updatedAt = remote.updatedAt;
    const category = categories.get(incoming.categoryId);
    if (!category || !isSharedCategory(category)) continue;
    const local = entries.get(remote.id);
    if (!local) {
      entries.set(incoming.id, incoming);
      upsertEntries.add(incoming.id);
      dropTombstone('entry', remote.id);
      continue;
    }
    if (beats(remoteRank, { updatedAt: local.updatedAt, deleted: false })) {
      entries.set(incoming.id, incoming);
      upsertEntries.add(incoming.id);
      dropTombstone('entry', remote.id);
    }
  }

  for (const remote of remoteAccounts) {
    const remoteRank = { updatedAt: remote.updatedAt, deleted: remote.deleted };
    if (tombstoneHolds('account', remote.id, remoteRank)) continue;
    const local = accounts.get(remote.id);
    if (local && !isSharedAccount(local)) continue;

    if (remote.deleted) {
      if (!local) {
        dropTombstone('account', remote.id);
        continue;
      }
      if (beats({ updatedAt: local.updatedAt, deleted: false }, remoteRank)) continue;
      accounts.delete(remote.id);
      deleteAccounts.add(remote.id);
      continue;
    }

    if (!remote.account) continue;
    const incoming = cloneAccount(remote.account);
    incoming.id = remote.id;
    incoming.shared = true;
    incoming.updatedAt = remote.updatedAt;
    if (!local) {
      accounts.set(incoming.id, incoming);
      upsertAccounts.add(incoming.id);
      dropTombstone('account', remote.id);
      continue;
    }
    if (beats(remoteRank, { updatedAt: local.updatedAt, deleted: false })) {
      accounts.set(incoming.id, incoming);
      upsertAccounts.add(incoming.id);
      dropTombstone('account', remote.id);
    }
  }

  for (const [key, tomb] of [...tombstones]) {
    if (tomb.kind === 'category') {
      const local = categories.get(tomb.id);
      if (local && isSharedCategory(local) && beats({ updatedAt: timeOf(local), deleted: false }, { updatedAt: tomb.updatedAt, deleted: true })) {
        tombstones.delete(key);
      }
      continue;
    }
    if (tomb.kind === 'account') {
      const local = accounts.get(tomb.id);
      if (local && isSharedAccount(local) && beats({ updatedAt: local.updatedAt, deleted: false }, { updatedAt: tomb.updatedAt, deleted: true })) {
        tombstones.delete(key);
      }
      continue;
    }
    const local = entries.get(tomb.id);
    const category = local ? categories.get(local.categoryId) : undefined;
    if (local && isSharedCategory(category) && beats({ updatedAt: local.updatedAt, deleted: false }, { updatedAt: tomb.updatedAt, deleted: true })) {
      tombstones.delete(key);
    }
  }

  const remoteByKey = new Map(input.remote.map((row) => [tombKey(row.kind, row.id), row]));
  const push: PushOp[] = [];

  for (const category of categories.values()) {
    if (!isSharedCategory(category)) continue;
    const remote = remoteByKey.get(tombKey('category', category.id));
    const localRank = { updatedAt: timeOf(category), deleted: false };
    if (!remote || beats(localRank, { updatedAt: remote.updatedAt, deleted: remote.deleted })) {
      push.push({ op: 'upsert', kind: 'category', id: category.id, updatedAt: timeOf(category) });
    }
  }

  for (const entry of entries.values()) {
    const category = categories.get(entry.categoryId);
    if (!isSharedCategory(category)) continue;
    const remote = remoteByKey.get(tombKey('entry', entry.id));
    const localRank = { updatedAt: entry.updatedAt, deleted: false };
    if (!remote || beats(localRank, { updatedAt: remote.updatedAt, deleted: remote.deleted })) {
      push.push({ op: 'upsert', kind: 'entry', id: entry.id, updatedAt: entry.updatedAt, categoryId: entry.categoryId });
    }
  }

  for (const account of accounts.values()) {
    if (!isSharedAccount(account)) continue;
    const remote = remoteByKey.get(tombKey('account', account.id));
    const localRank = { updatedAt: account.updatedAt, deleted: false };
    if (!remote || beats(localRank, { updatedAt: remote.updatedAt, deleted: remote.deleted })) {
      push.push({ op: 'upsert', kind: 'account', id: account.id, updatedAt: account.updatedAt });
    }
  }

  for (const tomb of [...tombstones.values()]) {
    const remote = remoteByKey.get(tombKey(tomb.kind, tomb.id));
    const tombRank = { updatedAt: tomb.updatedAt, deleted: true };
    if (!remote || beats(tombRank, { updatedAt: remote.updatedAt, deleted: remote.deleted })) {
      push.push({
        op: 'delete',
        kind: tomb.kind,
        id: tomb.id,
        updatedAt: tomb.updatedAt,
        categoryId: tomb.categoryId,
      });
      continue;
    }
    tombstones.delete(tombKey(tomb.kind, tomb.id));
  }

  return {
    categories: [...categories.values()],
    entries: [...entries.values()],
    accounts: [...accounts.values()],
    tombstones: [...tombstones.values()],
    upsertCategoryIds: [...upsertCategories],
    upsertEntryIds: [...upsertEntries],
    upsertAccountIds: [...upsertAccounts],
    deleteCategoryIds: [...deleteCategories],
    deleteEntryIds: [...deleteEntries],
    deleteAccountIds: [...deleteAccounts],
    push,
  };
}
