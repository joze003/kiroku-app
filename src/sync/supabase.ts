import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CipherRecord, HouseholdMember, SyncTransport } from './types';

interface HouseholdRow {
  household_id: string;
  invite_code: string;
  kdf_salt: string;
  kdf_iterations: number;
  key_check_iv: string;
  key_check_ct: string;
}

interface SyncRow {
  id: string;
  kind: 'category' | 'entry' | 'account';
  updated_at: number;
  deleted_at: number | null;
  author_id: string;
  iv: string;
  ct: string;
}

let cached: { url: string; anonKey: string; client: SupabaseClient } | null = null;

export function clientFor(url: string, anonKey: string): SupabaseClient {
  if (cached && cached.url === url && cached.anonKey === anonKey) return cached.client;
  const client = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'hibi-sync-auth',
    },
  });
  cached = { url, anonKey, client };
  return client;
}

export function dropClient(): void {
  cached = null;
}

function raise(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function firstHousehold(data: HouseholdRow[] | HouseholdRow | null): HouseholdRow {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.household_id || !row.kdf_salt || !row.key_check_iv || !row.key_check_ct) {
    throw new Error('schema cache');
  }
  return row;
}

export async function signUpWithEmail(client: SupabaseClient, email: string, password: string): Promise<'session' | 'confirm'> {
  const { data, error } = await client.auth.signUp({ email, password });
  raise(error);
  return data.session ? 'session' : 'confirm';
}

export async function signInWithEmail(client: SupabaseClient, email: string, password: string): Promise<string> {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  raise(error);
  if (!data.user) throw new Error('invalid login');
  return data.user.id;
}

export async function signOut(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signOut();
  raise(error);
}

export async function sessionIdentity(client: SupabaseClient): Promise<{ id: string; email: string } | null> {
  const { data, error } = await client.auth.getSession();
  raise(error);
  const user = data.session?.user;
  if (!user) return null;
  return { id: user.id, email: typeof user.email === 'string' ? user.email.trim() : '' };
}

export async function sessionUserId(client: SupabaseClient): Promise<string | null> {
  const identity = await sessionIdentity(client);
  return identity?.id ?? null;
}

export async function sessionAccessToken(client: SupabaseClient): Promise<string | null> {
  const { data, error } = await client.auth.getSession();
  raise(error);
  return data.session?.access_token ?? null;
}

export interface OwnHousehold {
  id: string;
  inviteCode: string;
  kdfSalt: string;
  kdfIterations: number;
  keyCheckIv: string;
  keyCheckCt: string;
  members: HouseholdMember[];
}

/**
 * The signed-in user's household, if `household_members` / `households` RLS can see it.
 * A fresh device has no local household id, but membership is still visible because
 * `is_member` is true for that user's own row.
 */
export async function fetchOwnHousehold(client: SupabaseClient): Promise<OwnHousehold | null> {
  const { data, error } = await client.from('household_members').select('household_id, user_id, display_name');
  raise(error);
  const memberships = (data ?? []) as { household_id?: string; user_id?: string; display_name?: string }[];
  const householdId = memberships.find((row) => row.household_id)?.household_id;
  if (!householdId) return null;
  const { data: homes, error: homeError } = await client
    .from('households')
    .select('id, invite_code, kdf_salt, kdf_iterations, key_check_iv, key_check_ct')
    .eq('id', householdId)
    .limit(1);
  raise(homeError);
  const home = ((homes ?? []) as {
    id?: string;
    invite_code?: string;
    kdf_salt?: string;
    kdf_iterations?: number;
    key_check_iv?: string;
    key_check_ct?: string;
  }[])[0];
  const iterations = Number(home?.kdf_iterations);
  if (!home?.id || !home.kdf_salt || !home.key_check_iv || !home.key_check_ct || !Number.isFinite(iterations)) return null;
  const members = memberships
    .filter((row) => row.household_id === home.id && row.user_id)
    .map((row) => ({ userId: row.user_id as string, displayName: row.display_name ?? '' }));
  return {
    id: home.id,
    inviteCode: home.invite_code?.trim() ?? '',
    kdfSalt: home.kdf_salt,
    kdfIterations: iterations,
    keyCheckIv: home.key_check_iv,
    keyCheckCt: home.key_check_ct,
    members,
  };
}

/** Invite code currently stored for this household. Members can read it under existing RLS. */
export async function readHouseholdInvite(client: SupabaseClient, householdId: string): Promise<string | null> {
  const { data, error } = await client.from('households').select('invite_code').eq('id', householdId).limit(1);
  raise(error);
  const row = ((data ?? []) as { invite_code?: string }[])[0];
  const code = row?.invite_code?.trim() ?? '';
  return code || null;
}

export async function createHousehold(
  client: SupabaseClient,
  input: {
    id: string;
    inviteCode: string;
    kdfSalt: string;
    kdfIterations: number;
    keyCheckIv: string;
    keyCheckCt: string;
    displayName: string;
  },
): Promise<HouseholdRow> {
  const { data, error } = await client.rpc('create_household', {
    p_id: input.id,
    p_invite_code: input.inviteCode,
    p_kdf_salt: input.kdfSalt,
    p_kdf_iterations: input.kdfIterations,
    p_key_check_iv: input.keyCheckIv,
    p_key_check_ct: input.keyCheckCt,
    p_display_name: input.displayName,
  });
  raise(error);
  return firstHousehold(data as HouseholdRow[] | HouseholdRow | null);
}

export async function joinHousehold(client: SupabaseClient, code: string, displayName: string): Promise<HouseholdRow> {
  const { data, error } = await client.rpc('join_household', { p_code: code, p_display_name: displayName });
  raise(error);
  return firstHousehold(data as HouseholdRow[] | HouseholdRow | null);
}

export async function rotateInvite(client: SupabaseClient, householdId: string, code: string): Promise<void> {
  const { error } = await client.rpc('rotate_invite', { p_household: householdId, p_code: code });
  raise(error);
}

export async function listMembers(client: SupabaseClient, householdId: string): Promise<HouseholdMember[]> {
  const { data, error } = await client.from('household_members').select('user_id, display_name').eq('household_id', householdId);
  raise(error);
  const rows = (data ?? []) as { user_id: string; display_name: string }[];
  return rows.map((row) => ({ userId: row.user_id, displayName: row.display_name }));
}

export async function leaveMembership(client: SupabaseClient, householdId: string, userId: string): Promise<void> {
  const { error } = await client.from('household_members').delete().eq('household_id', householdId).eq('user_id', userId);
  raise(error);
}

function toRow(record: CipherRecord): Record<string, unknown> {
  return {
    kind: record.kind,
    id: record.id,
    updated_at: record.updatedAt,
    deleted_at: record.deletedAt,
    author_id: record.authorId,
    iv: record.iv,
    ct: record.ct,
  };
}

export function createTransport(client: SupabaseClient, householdId: string): SyncTransport {
  return {
    async pullRecords() {
      const pageSize = 1000;
      const all: CipherRecord[] = [];
      let from = 0;
      for (;;) {
        const { data, error } = await client
          .from('sync_records')
          .select('id, kind, updated_at, deleted_at, author_id, iv, ct')
          .eq('household_id', householdId)
          .range(from, from + pageSize - 1);
        raise(error);
        const rows = (data ?? []) as SyncRow[];
        for (const row of rows) {
          if (row.kind !== 'category' && row.kind !== 'entry' && row.kind !== 'account') continue;
          all.push({
            id: row.id,
            kind: row.kind,
            updatedAt: Number(row.updated_at),
            deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
            authorId: row.author_id,
            iv: row.iv,
            ct: row.ct,
          });
        }
        if (rows.length < pageSize) break;
        from += pageSize;
      }
      return all;
    },
    async pushRecords(records) {
      const size = 100;
      for (let index = 0; index < records.length; index += size) {
        const chunk = records.slice(index, index + size).map(toRow);
        const { error } = await client.rpc('upsert_sync_records', { p_household: householdId, p_rows: chunk });
        raise(error);
      }
    },
  };
}

export function subscribeRecords(client: SupabaseClient, householdId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`hibi-sync-${householdId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_records', filter: `household_id=eq.${householdId}` }, () => onChange())
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}
