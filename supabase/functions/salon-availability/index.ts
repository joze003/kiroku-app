import { parseAvailabilityPage, parseCoupons } from './parse.ts';

/**
 * Relay for 米城さんの空き. Deploy with the repo's supabase/config.toml
 * (verify_jwt = false). The browser cannot call Hot Pepper directly.
 *
 * POST { "action": "availability", "salon": "annan", "couponId": "CP...", "couponName"?: "...", "refresh"?: false, "week"?: 0 }
 * POST { "action": "coupons", "salon": "annan" }
 *
 * Unknown salons, stylist pairs, and browser origins are rejected.
 * `week` is the Hot Pepper offset: 0 is the 7 days starting today, 1 is the next 7.
 * One session request plus one calendar request per salon.
 */

const PAGE_ORIGIN = 'https://joze003.github.io';
const CACHE_MS = 3 * 60 * 1000;
const UPSTREAM = 'https://beauty.hotpepper.jp';
const USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const SALONS = {
  annan: { storeId: 'H000397208', stylistId: 'T000452019', stylistName: '米城 雄太' },
  toap: { storeId: 'H000594252', stylistId: 'T000785325', stylistName: '米城 雄太' },
  ruset: { storeId: 'H000780457', stylistId: 'T001058744', stylistName: '米城 雄太' },
} as const;

type SalonId = keyof typeof SALONS;
type Salon = (typeof SALONS)[SalonId];

const COUPON_ID = /^CP\d{6,20}$/;
const WEEK_MAX = 8;

type CacheEntry = { at: number; body: unknown };
const cache = new Map<string, CacheEntry>();

type Body = {
  action?: unknown;
  salon?: unknown;
  storeId?: unknown;
  stylistId?: unknown;
  couponId?: unknown;
  couponName?: unknown;
  refresh?: unknown;
  week?: unknown;
};

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin === PAGE_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', PAGE_ORIGIN);
    headers.set('Access-Control-Allow-Headers', 'authorization, x-client-info, apikey, content-type');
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
  return origin !== null && origin !== PAGE_ORIGIN;
}

function resolveSalon(body: Body): { id: SalonId; salon: Salon } | null {
  const id = typeof body.salon === 'string' ? body.salon : '';
  const known = id in SALONS ? SALONS[id as SalonId] : null;
  const storeId = typeof body.storeId === 'string' ? body.storeId : '';
  const stylistId = typeof body.stylistId === 'string' ? body.stylistId : '';
  const pair = (Object.entries(SALONS) as [SalonId, Salon][]).find(
    ([, salon]) => salon.storeId === storeId && salon.stylistId === stylistId,
  );
  if (known && (storeId || stylistId)) {
    if (!pair || pair[0] !== id) return null;
    return { id: id as SalonId, salon: known };
  }
  if (known) return { id: id as SalonId, salon: known };
  if (pair && !id) return { id: pair[0], salon: pair[1] };
  return null;
}

function remember(key: string, body: unknown): void {
  cache.set(key, { at: Date.now(), body });
  if (cache.size <= 24) return;
  const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  if (oldest) cache.delete(oldest[0]);
}

function recall(key: string): unknown | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) {
    cache.delete(key);
    return null;
  }
  return hit.body;
}

function mergeCookies(jar: string, headers: Headers): string {
  const map = new Map<string, string>();
  for (const part of jar.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    map.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const listed = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of listed) {
    const pair = raw.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name || !value) map.delete(name);
    else map.set(name, value);
  }
  return [...map.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

async function fetchHtml(url: string, cookie: string): Promise<{ status: number; html: string; cookie: string }> {
  let current = url;
  let jar = cookie;
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ja,en;q=0.5',
        Cookie: jar,
      },
    });
    jar = mergeCookies(jar, response.headers);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return { status: response.status, html: '', cookie: jar };
      const next = new URL(location, current);
      if (next.hostname !== 'beauty.hotpepper.jp') return { status: response.status, html: '', cookie: jar };
      current = next.toString();
      continue;
    }
    const html = await response.text();
    return { status: response.status, html, cookie: jar };
  }
  return { status: 0, html: '', cookie: jar };
}

function fetchedAt(): string {
  return new Date().toISOString();
}

function weekOffset(value: unknown): number | null {
  if (value === undefined || value === null || value === '' || value === 'this' || value === 0 || value === '0') return 0;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > WEEK_MAX) return null;
  return parsed;
}

async function loadAvailability(id: SalonId, salon: Salon, couponId: string, couponName: string, week: number): Promise<unknown> {
  const sessionUrl = `${UPSTREAM}/CSP/bt/reserve/?storeId=${salon.storeId}&stylistId=${salon.stylistId}`;
  const session = await fetchHtml(sessionUrl, '');
  if (session.status !== 200 || !session.cookie) throw new Error('session');
  const weekQuery = week > 0 ? `&week=${week}` : '';
  const calendarUrl = `${UPSTREAM}/CSP/bt/reserve/afterCoupon?storeId=${salon.storeId}&couponId=${couponId}&add=0&stylistId=${salon.stylistId}${weekQuery}`;
  const calendar = await fetchHtml(calendarUrl, session.cookie);
  if (calendar.status !== 200 || !calendar.html) throw new Error('calendar');
  const parsed = parseAvailabilityPage(calendar.html, { stylistName: salon.stylistName, couponName });
  return {
    salon: id,
    storeId: salon.storeId,
    stylistId: salon.stylistId,
    couponId,
    couponName: parsed.couponName,
    missing: parsed.missing,
    fetchedAt: fetchedAt(),
    week,
    days: parsed.days,
  };
}

async function loadCoupons(id: SalonId, salon: Salon): Promise<unknown> {
  const sessionUrl = `${UPSTREAM}/CSP/bt/reserve/?storeId=${salon.storeId}&stylistId=${salon.stylistId}`;
  const session = await fetchHtml(sessionUrl, '');
  if (session.status !== 200 || !session.html) throw new Error('coupons');
  return {
    salon: id,
    storeId: salon.storeId,
    stylistId: salon.stylistId,
    fetchedAt: fetchedAt(),
    coupons: parseCoupons(session.html),
  };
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
    if (text.length > 4000) return json({ error: 'bad request' }, 400, headers);
    body = JSON.parse(text) as Body;
  } catch {
    return json({ error: 'bad request' }, 400, headers);
  }

  const resolved = resolveSalon(body);
  if (!resolved) return json({ error: 'unknown salon' }, 400, headers);
  const refresh = body.refresh === true;

  try {
    if (body.action === 'coupons') {
      const key = `coupons:${resolved.id}`;
      if (!refresh) {
        const hit = recall(key);
        if (hit) return json(hit, 200, headers);
      }
      const payload = await loadCoupons(resolved.id, resolved.salon);
      remember(key, payload);
      return json(payload, 200, headers);
    }
    if (body.action === 'availability') {
      const couponId = typeof body.couponId === 'string' ? body.couponId : '';
      if (!COUPON_ID.test(couponId)) return json({ error: 'bad coupon' }, 400, headers);
      const week = weekOffset(body.week);
      if (week === null) return json({ error: 'bad week' }, 400, headers);
      const couponName = typeof body.couponName === 'string' ? body.couponName.slice(0, 200) : '';
      const key = `availability:${resolved.id}:${couponId}:${couponName}:${week}`;
      if (!refresh) {
        const hit = recall(key);
        if (hit) return json(hit, 200, headers);
      }
      const payload = await loadAvailability(resolved.id, resolved.salon, couponId, couponName, week);
      remember(key, payload);
      return json(payload, 200, headers);
    }
    return json({ error: 'bad action' }, 400, headers);
  } catch {
    return json({ error: 'upstream' }, 502, headers);
  }
});
