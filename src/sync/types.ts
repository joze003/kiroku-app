import type { Account, Category, Entry } from '../types';

export type ShareMode = 'shared' | 'private';

export type RecordKind = 'category' | 'entry' | 'account';

export class SyncError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
  }
}

/** Cipher row stored on the server. The body is only inside `ct`. */
export interface CipherRecord {
  id: string;
  kind: RecordKind;
  updatedAt: number;
  deletedAt: number | null;
  authorId: string;
  iv: string;
  ct: string;
}

export interface SyncTransport {
  pullRecords(): Promise<CipherRecord[]>;
  pushRecords(records: CipherRecord[]): Promise<void>;
}

export type SyncPayload =
  | { v: 1; kind: 'category'; category: Category }
  | { v: 1; kind: 'entry'; entry: Entry }
  | { v: 1; kind: 'account'; account: Account }
  | { v: 1; kind: 'tombstone' };

export interface Tombstone {
  kind: RecordKind;
  id: string;
  categoryId: string | null;
  updatedAt: number;
}

/** A server row after the couple key has opened it. */
export interface RemotePlain {
  id: string;
  kind: RecordKind;
  categoryId: string | null;
  updatedAt: number;
  deleted: boolean;
  authorId: string;
  category?: Category;
  entry?: Entry;
  account?: Account;
}

export interface PushOp {
  op: 'upsert' | 'delete';
  kind: RecordKind;
  id: string;
  updatedAt: number;
  categoryId?: string | null;
}

export interface MergeInput {
  categories: Category[];
  entries: Entry[];
  accounts?: Account[];
  tombstones: Tombstone[];
  remote: RemotePlain[];
}

export interface MergeResult {
  categories: Category[];
  entries: Entry[];
  accounts: Account[];
  tombstones: Tombstone[];
  upsertCategoryIds: string[];
  upsertEntryIds: string[];
  upsertAccountIds: string[];
  deleteCategoryIds: string[];
  deleteEntryIds: string[];
  deleteAccountIds: string[];
  push: PushOp[];
}

export interface SyncSettings {
  v: 1;
  supabaseUrl: string;
  supabaseAnonKey: string;
  email: string;
  displayName: string;
  userId: string | null;
  householdId: string | null;
  inviteCode: string | null;
  kdfSaltB64: string | null;
  kdfIterations: number | null;
  keyCheckIv: string | null;
  keyCheckCt: string | null;
  wrappedKeyIv: string | null;
  wrappedKeyCt: string | null;
  lastSyncAt: number | null;
}

export interface HouseholdMember {
  userId: string;
  displayName: string;
}

export const SYNC_SETTINGS_KEY = 'sync-settings';
export const SYNC_TOMBSTONES_KEY = 'sync-tombstones';

export function emptySettings(url = '', anonKey = ''): SyncSettings {
  return {
    v: 1,
    supabaseUrl: url,
    supabaseAnonKey: anonKey,
    email: '',
    displayName: '',
    userId: null,
    householdId: null,
    inviteCode: null,
    kdfSaltB64: null,
    kdfIterations: null,
    keyCheckIv: null,
    keyCheckCt: null,
    wrappedKeyIv: null,
    wrappedKeyCt: null,
    lastSyncAt: null,
  };
}
