import { builtinServer, getSyncView } from './sync/controller';
import { clientFor, sessionAccessToken } from './sync/supabase';
import { normalizeServerUrl } from './sync/crypto';

export type PushStatus =
  | 'sync'
  | 'unsupported'
  | 'homescreen'
  | 'permission'
  | 'denied'
  | 'off'
  | 'ready';

export const PUSH_STATUS_LABEL: Record<PushStatus, string> = {
  sync: '同期未接続',
  unsupported: 'ブラウザ未対応',
  homescreen: 'ホーム画面に追加が必要',
  permission: '通知許可が必要',
  denied: '通知が拒否されているよ',
  off: '通知オフ',
  ready: '通知オン・受信準備OK',
};

function ios(): boolean {
  return typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function standalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && !!(navigator as Navigator & { standalone?: boolean }).standalone);
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function pushRelayTarget(): { origin: string; anonKey: string } | null {
  const builtin = builtinServer();
  const saved = getSyncView();
  const raw = builtin.url || saved.url;
  const origin = normalizeServerUrl(raw);
  const anonKey = (builtin.url ? builtin.anonKey : saved.anonKey).trim();
  if (!origin || !anonKey) return null;
  return { origin, anonKey };
}

export async function readPushStatus(): Promise<PushStatus> {
  const view = getSyncView();
  if (!view.householdId || !view.userId || !view.hasCoupleKey) return 'sync';
  if (!pushSupported()) return 'unsupported';
  if (ios() && !standalone()) return 'homescreen';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'permission';
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return subscription ? 'ready' : 'off';
  } catch {
    return 'unsupported';
  }
}

function urlBase64ToUint8Array(base64: string): BufferSource {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output.buffer;
}

async function authorizedFetch(body: unknown): Promise<Response> {
  const target = pushRelayTarget();
  const view = getSyncView();
  if (!target || !view.url || !view.anonKey) throw new Error('sync');
  const token = await sessionAccessToken(clientFor(view.url, view.anonKey));
  if (!token) throw new Error('auth');
  return fetch(`${target.origin}/functions/v1/push-notify`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      apikey: target.anonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

async function publicFetch(body: unknown): Promise<Response> {
  const target = pushRelayTarget();
  if (!target) throw new Error('sync');
  return fetch(`${target.origin}/functions/v1/push-notify`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      apikey: target.anonKey,
      Authorization: `Bearer ${target.anonKey}`,
    },
    body: JSON.stringify(body),
  });
}

export async function fetchVapidPublicKey(): Promise<string> {
  const response = await publicFetch({ action: 'vapid' });
  if (!response.ok) throw new Error('vapid');
  const payload = (await response.json()) as { publicKey?: unknown };
  if (typeof payload.publicKey !== 'string' || payload.publicKey.length < 20) throw new Error('vapid');
  return payload.publicKey;
}

export async function enablePush(): Promise<void> {
  const view = getSyncView();
  if (!view.householdId || !view.userId || !view.url || !view.anonKey) throw new Error('sync');
  if (!pushSupported()) throw new Error('unsupported');
  if (ios() && !standalone()) throw new Error('homescreen');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('permission');
  const publicKey = await fetchVapidPublicKey();
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));
  const json = subscription.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new Error('subscribe');
  const client = clientFor(view.url, view.anonKey);
  const { error } = await client.from('push_subscriptions').upsert(
    {
      household_id: view.householdId,
      user_id: view.userId,
      endpoint,
      p256dh,
      auth,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  );
  if (error) throw new Error(error.message);
}

export async function disablePush(): Promise<void> {
  const view = getSyncView();
  let endpoint = '';
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    endpoint = subscription?.endpoint ?? '';
    if (subscription) await subscription.unsubscribe();
  } catch {
    /* still drop the server row when we can */
  }
  if (!view.url || !view.anonKey || !view.userId) return;
  const client = clientFor(view.url, view.anonKey);
  let query = client.from('push_subscriptions').delete().eq('user_id', view.userId);
  if (endpoint) query = query.eq('endpoint', endpoint);
  const { error } = await query;
  if (error) throw new Error(error.message);
}

export async function sendTestPush(): Promise<void> {
  const response = await authorizedFetch({ action: 'test' });
  if (!response.ok) throw new Error('test');
}

export async function currentPushEndpoint(): Promise<string> {
  if (!pushSupported()) return '';
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return '';
    const subscription = await registration.pushManager.getSubscription();
    return subscription?.endpoint ?? '';
  } catch {
    return '';
  }
}

export async function sendPartnerUpdate(input: {
  householdId: string;
  title: string;
  body: string;
  url: string;
  senderEndpoint?: string;
}): Promise<void> {
  const response = await authorizedFetch({
    action: 'partner-update',
    household_id: input.householdId,
    title: input.title,
    body: input.body,
    url: input.url,
    ...(input.senderEndpoint ? { sender_endpoint: input.senderEndpoint } : {}),
  });
  if (!response.ok) throw new Error('partner');
}
