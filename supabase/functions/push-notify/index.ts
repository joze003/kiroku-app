import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.86.0';
import { dailyNoticeCopy, deadlineNoticeCopy, dueDailyReminders, dueDeadlineReminders, jstClock, type DailyRow, type ReminderRow } from './schedule.ts';
import { sendWebPush, type PushSubscriptionKeys } from './webpush.ts';

/**
 * ぴぴのーと Web Push.
 * verify_jwt is off so cron can call with x-cron-secret. User actions check the JWT here.
 *
 * POST { action: 'vapid' }
 * POST { action: 'test' } + Authorization Bearer user JWT
 * POST { action: 'partner-update', household_id, title, body, url } + JWT
 * POST { action: 'cron' } + x-cron-secret
 */

const PAGE_ORIGINS = new Set(['https://joze003.github.io', 'http://127.0.0.1:4173', 'http://localhost:4173', 'http://127.0.0.1:5173', 'http://localhost:5173']);
const APP_URL = 'https://joze003.github.io/kiroku-app/';

type Body = {
  action?: unknown;
  household_id?: unknown;
  title?: unknown;
  body?: unknown;
  url?: unknown;
  sender_endpoint?: unknown;
};

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && PAGE_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'authorization, x-client-info, apikey, content-type, x-cron-secret');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Max-Age', '600');
    headers.set('Vary', 'Origin');
  }
  return headers;
}

function json(body: unknown, status: number, extra?: Headers): Response {
  const headers = extra ?? new Headers();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

function rejectOrigin(origin: string | null): boolean {
  return origin !== null && !PAGE_ORIGINS.has(origin);
}

function env(name: string): string {
  return (Deno.env.get(name) ?? '').trim();
}

async function secret(admin: SupabaseClient, name: string): Promise<string> {
  const fromEnv = env(name);
  if (fromEnv) return fromEnv;
  const { data, error } = await admin.rpc('get_push_secret', { secret_name: name });
  if (error) throw new Error(error.message);
  return typeof data === 'string' ? data.trim() : '';
}

function adminClient(): SupabaseClient {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('missing service role');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function userClient(jwt: string): SupabaseClient {
  const url = env('SUPABASE_URL');
  const anon = env('SUPABASE_ANON_KEY');
  if (!url || !anon) throw new Error('missing anon');
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}

function bearer(req: Request): string {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? '';
}

async function requireUser(req: Request): Promise<{ id: string }> {
  const jwt = bearer(req);
  if (!jwt) throw new Error('auth');
  const { data, error } = await userClient(jwt).auth.getUser(jwt);
  if (error || !data.user) throw new Error('auth');
  return { id: data.user.id };
}

async function vapidKeys(admin: SupabaseClient): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  const publicKey = await secret(admin, 'VAPID_PUBLIC_KEY');
  const privateKey = await secret(admin, 'VAPID_PRIVATE_KEY');
  const subject = (await secret(admin, 'VAPID_SUBJECT')) || 'mailto:pipinote@localhost';
  if (!publicKey || !privateKey) throw new Error('missing vapid');
  return { publicKey, privateKey, subject };
}

async function deliver(
  admin: SupabaseClient,
  rows: (PushSubscriptionKeys & { id: string })[],
  payload: { title: string; body: string; url: string },
): Promise<{ sent: number; removed: number }> {
  const vapid = await vapidKeys(admin);
  let sent = 0;
  let removed = 0;
  for (const row of rows) {
    try {
      const status = await sendWebPush(row, payload, vapid);
      if (status === 404 || status === 410) {
        await admin.from('push_subscriptions').delete().eq('id', row.id);
        removed += 1;
        continue;
      }
      if (status >= 200 && status < 300) sent += 1;
    } catch {
      /* one bad endpoint should not stop the rest */
    }
  }
  return { sent, removed };
}

async function subscriptionsForUsers(admin: SupabaseClient, userIds: string[]): Promise<(PushSubscriptionKeys & { id: string; household_id: string; user_id: string })[]> {
  if (!userIds.length) return [];
  const { data, error } = await admin.from('push_subscriptions').select('id, household_id, user_id, endpoint, p256dh, auth').in('user_id', userIds);
  if (error) throw new Error(error.message);
  return (data ?? []) as (PushSubscriptionKeys & { id: string; household_id: string; user_id: string })[];
}

async function householdMemberIds(admin: SupabaseClient, householdId: string): Promise<string[]> {
  const { data, error } = await admin.from('household_members').select('user_id').eq('household_id', householdId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { user_id: string }[]).map((row) => row.user_id);
}

async function isMember(admin: SupabaseClient, householdId: string, userId: string): Promise<boolean> {
  const { data, error } = await admin.from('household_members').select('user_id').eq('household_id', householdId).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers = corsHeaders(origin);
  if (rejectOrigin(origin)) return json({ error: 'origin' }, 403, headers);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, headers);

  let body: Body;
  try {
    const text = await req.text();
    if (text.length > 8000) return json({ error: 'bad request' }, 400, headers);
    body = text ? (JSON.parse(text) as Body) : {};
  } catch {
    return json({ error: 'bad request' }, 400, headers);
  }

  try {
    const admin = adminClient();
    if (body.action === 'vapid') {
      const publicKey = await secret(admin, 'VAPID_PUBLIC_KEY');
      if (!publicKey) return json({ error: 'missing vapid' }, 500, headers);
      return json({ publicKey }, 200, headers);
    }

    if (body.action === 'cron') {
      const expected = await secret(admin, 'PUSH_CRON_SECRET');
      const given = (req.headers.get('x-cron-secret') ?? '').trim();
      if (!expected || given !== expected) return json({ error: 'forbidden' }, 403, headers);
      const now = new Date();
      const clock = jstClock(now);
      const [{ data: reminders, error: reminderError }, { data: dailies, error: dailyError }] = await Promise.all([
        admin.from('reminder_items').select('household_id, entry_id, category_id, category_name, title, deadline_date, notify_days, notify_time, notified_keys'),
        admin.from('notification_categories').select('household_id, category_id, category_name, daily_enabled, daily_time, daily_skip_if_recorded, last_recorded_date, last_daily_notified_date'),
      ]);
      if (reminderError) throw new Error(reminderError.message);
      if (dailyError) throw new Error(dailyError.message);

      let sent = 0;
      for (const item of dueDeadlineReminders((reminders ?? []) as ReminderRow[], now)) {
        const members = await householdMemberIds(admin, item.row.household_id);
        const subs = await subscriptionsForUsers(admin, members);
        const copy = deadlineNoticeCopy(item.row.category_name, item.row.title, item.days, String(item.row.deadline_date).slice(0, 10));
        const result = await deliver(admin, subs, { ...copy, url: `${APP_URL}#/e/${encodeURIComponent(item.row.entry_id)}` });
        sent += result.sent;
        const nextKeys = [...new Set([...(item.row.notified_keys ?? []), item.key])];
        await admin.from('reminder_items').update({ notified_keys: nextKeys, updated_at: now.toISOString() }).eq('household_id', item.row.household_id).eq('entry_id', item.row.entry_id);
      }

      for (const row of dueDailyReminders((dailies ?? []) as DailyRow[], now)) {
        const members = await householdMemberIds(admin, row.household_id);
        const subs = await subscriptionsForUsers(admin, members);
        const copy = dailyNoticeCopy(row.category_name, row.daily_time);
        const result = await deliver(admin, subs, { ...copy, url: `${APP_URL}#/c/${encodeURIComponent(row.category_id)}/new` });
        sent += result.sent;
        await admin
          .from('notification_categories')
          .update({ last_daily_notified_date: clock.date, updated_at: now.toISOString() })
          .eq('household_id', row.household_id)
          .eq('category_id', row.category_id);
      }
      return json({ ok: true, sent, date: clock.date, slot: clock.slot }, 200, headers);
    }

    const user = await requireUser(req);

    if (body.action === 'test') {
      const { data, error } = await admin.from('push_subscriptions').select('id, household_id, user_id, endpoint, p256dh, auth').eq('user_id', user.id);
      if (error) throw new Error(error.message);
      const result = await deliver(admin, (data ?? []) as (PushSubscriptionKeys & { id: string })[], {
        title: 'ぴぴのーと',
        body: 'テスト通知だよ',
        url: APP_URL,
      });
      return json({ ok: true, ...result }, 200, headers);
    }

    if (body.action === 'partner-update') {
      const householdId = clip(body.household_id, 80);
      if (!householdId || !(await isMember(admin, householdId, user.id))) return json({ error: 'forbidden' }, 403, headers);
      const members = await householdMemberIds(admin, householdId);
      const senderEndpoint = clip(body.sender_endpoint, 2000);
      const subs = senderEndpoint
        ? (await subscriptionsForUsers(admin, members)).filter((row) => row.endpoint !== senderEndpoint)
        : await subscriptionsForUsers(admin, members.filter((id) => id !== user.id));
      const title = clip(body.title, 80) || 'ぴぴのーと';
      const text = clip(body.body, 160) || '相手が記録を更新したよ';
      const url = clip(body.url, 300) || APP_URL;
      const result = await deliver(admin, subs, { title, body: text, url });
      return json({ ok: true, ...result }, 200, headers);
    }

    return json({ error: 'bad action' }, 400, headers);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'error';
    if (message === 'auth') return json({ error: 'auth' }, 401, headers);
    return json({ error: 'failed' }, 500, headers);
  }
});
