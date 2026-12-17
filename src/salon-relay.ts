import { normalizeServerUrl } from './sync/crypto';
import { builtinServer, getSyncView } from './sync/controller';
import { SALON_WEEK_MAX, YONEKI_SALONS, type CouponChoice, type CutId, type OpenDay } from './salons';

/** Phone cache. The relay keeps its own shorter memory cache. 更新 skips both. */
export const SALON_CACHE_MS = 4 * 60 * 1000;

const CHOICE_KEY = 'hibi-salon-coupons';
const CACHE_KEY = 'hibi-salon-cache';
const COUPON_ID = /^CP\d{6,20}$/;

export type AvailabilityBody = {
  salon: string;
  couponId: string;
  couponName: string;
  missing: boolean;
  fetchedAt: string;
  days: OpenDay[];
  /** 0 is the 7 days starting today in Tokyo. */
  week: number;
};

export type CouponsBody = {
  salon: string;
  fetchedAt: string;
  coupons: { couponId: string; name: string }[];
};

export type Choices = Record<CutId, Record<string, CouponChoice>>;

export class SalonRelayError extends Error {
  constructor(readonly kind: 'config' | 'upstream') {
    super(kind);
  }
}

const memory = new Map<string, string>();
const inflightAvailability = new Map<string, Promise<AvailabilityBody>>();
const inflightCoupons = new Map<string, Promise<CouponsBody>>();

function storageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return memory.get(key) ?? null;
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function storageSet(key: string, value: string): void {
  memory.set(key, value);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* the phone cache is optional; the screen still shows this visit */
  }
}

export function defaultChoices(): Choices {
  const mens: Record<string, CouponChoice> = {};
  const womens: Record<string, CouponChoice> = {};
  for (const salon of YONEKI_SALONS) {
    mens[salon.id] = { ...salon.defaults.mens };
    womens[salon.id] = { ...salon.defaults.womens };
  }
  return { mens, womens };
}

function readChoice(value: unknown, fallback: CouponChoice): CouponChoice {
  if (!value || typeof value !== 'object') return { ...fallback };
  const row = value as { couponId?: unknown; name?: unknown };
  if (typeof row.couponId !== 'string' || !COUPON_ID.test(row.couponId)) return { ...fallback };
  const name = typeof row.name === 'string' ? row.name.slice(0, 200) : '';
  return { couponId: row.couponId, name };
}

export function loadChoices(): Choices {
  const defaults = defaultChoices();
  const raw = storageGet(CHOICE_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as { mens?: unknown; womens?: unknown };
    const mens = parsed.mens && typeof parsed.mens === 'object' ? (parsed.mens as Record<string, unknown>) : {};
    const womens = parsed.womens && typeof parsed.womens === 'object' ? (parsed.womens as Record<string, unknown>) : {};
    for (const salon of YONEKI_SALONS) {
      defaults.mens[salon.id] = readChoice(mens[salon.id], defaults.mens[salon.id]);
      defaults.womens[salon.id] = readChoice(womens[salon.id], defaults.womens[salon.id]);
    }
    return defaults;
  } catch {
    return defaultChoices();
  }
}

export function saveChoices(choices: Choices): void {
  const clean = defaultChoices();
  for (const salon of YONEKI_SALONS) {
    clean.mens[salon.id] = readChoice(choices.mens?.[salon.id], clean.mens[salon.id]);
    clean.womens[salon.id] = readChoice(choices.womens?.[salon.id], clean.womens[salon.id]);
  }
  storageSet(CHOICE_KEY, JSON.stringify({ v: 1, ...clean }));
}

type CacheFile = {
  v: 1;
  availability: Record<string, AvailabilityBody>;
  coupons: Record<string, CouponsBody>;
};

function emptyCache(): CacheFile {
  return { v: 1, availability: {}, coupons: {} };
}

function fresh(fetchedAt: string): boolean {
  const at = Date.parse(fetchedAt);
  return Number.isFinite(at) && Date.now() - at < SALON_CACHE_MS;
}

function loadCache(): CacheFile {
  const raw = storageGet(CACHE_KEY);
  if (!raw) return emptyCache();
  try {
    const parsed = JSON.parse(raw) as Partial<CacheFile>;
    if (parsed.v !== 1 || !parsed.availability || !parsed.coupons) return emptyCache();
    return { v: 1, availability: parsed.availability, coupons: parsed.coupons };
  } catch {
    return emptyCache();
  }
}

function writeCache(file: CacheFile): void {
  const next = emptyCache();
  for (const [key, body] of Object.entries(file.availability)) {
    if (body && fresh(body.fetchedAt)) next.availability[key] = body;
  }
  for (const [key, body] of Object.entries(file.coupons)) {
    if (body && fresh(body.fetchedAt)) next.coupons[key] = body;
  }
  storageSet(CACHE_KEY, JSON.stringify(next));
}

function availabilityKey(salonId: string, couponId: string, week = 0): string {
  return `${salonId}:${couponId}:${week}`;
}

export function readCachedAvailability(salonId: string, couponId: string, week = 0): AvailabilityBody | null {
  const body = loadCache().availability[availabilityKey(salonId, couponId, week)];
  if (!body || body.salon !== salonId || body.couponId !== couponId || body.week !== week || !fresh(body.fetchedAt)) return null;
  return body;
}

export function forgetCachedAvailability(salonId: string, couponId: string, week = 0): void {
  const file = loadCache();
  delete file.availability[availabilityKey(salonId, couponId, week)];
  writeCache(file);
}

function isDay(value: unknown): value is OpenDay {
  if (!value || typeof value !== 'object') return false;
  const row = value as { label?: unknown; times?: unknown };
  if (typeof row.label !== 'string' || row.label.length > 24 || !Array.isArray(row.times)) return false;
  return row.times.every((time) => typeof time === 'string' && /^\d{1,2}:\d{2}$/.test(time));
}

function reportedWeek(value: unknown): number | null {
  if (value === 'this') return 0;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= SALON_WEEK_MAX) return value;
  return null;
}

function asAvailability(value: unknown, salonId: string, couponId: string, week: number): AvailabilityBody {
  if (!value || typeof value !== 'object') throw new SalonRelayError('upstream');
  const row = value as Record<string, unknown>;
  if (row.salon !== salonId || row.couponId !== couponId || typeof row.missing !== 'boolean') throw new SalonRelayError('upstream');
  if (typeof row.fetchedAt !== 'string' || !Number.isFinite(Date.parse(row.fetchedAt))) throw new SalonRelayError('upstream');
  if (!Array.isArray(row.days) || !row.days.every(isDay)) throw new SalonRelayError('upstream');
  const reported = reportedWeek(row.week);
  const resolved = reported === null && week === 0 ? 0 : reported;
  if (resolved !== week) throw new SalonRelayError('upstream');
  const couponName = typeof row.couponName === 'string' ? row.couponName : '';
  return {
    salon: salonId,
    couponId,
    couponName,
    missing: row.missing,
    fetchedAt: row.fetchedAt,
    days: row.missing ? [] : row.days,
    week,
  };
}

function asCoupons(value: unknown, salonId: string): CouponsBody {
  if (!value || typeof value !== 'object') throw new SalonRelayError('upstream');
  const row = value as Record<string, unknown>;
  if (row.salon !== salonId || typeof row.fetchedAt !== 'string' || !Array.isArray(row.coupons)) throw new SalonRelayError('upstream');
  const coupons: { couponId: string; name: string }[] = [];
  for (const item of row.coupons) {
    if (!item || typeof item !== 'object') continue;
    const coupon = item as { couponId?: unknown; name?: unknown };
    if (typeof coupon.couponId !== 'string' || !COUPON_ID.test(coupon.couponId)) continue;
    if (typeof coupon.name !== 'string' || !coupon.name.trim()) continue;
    coupons.push({ couponId: coupon.couponId, name: coupon.name.slice(0, 200) });
  }
  return { salon: salonId, fetchedAt: row.fetchedAt, coupons };
}

/**
 * Same project as couple sync. The build-time URL wins, because that is the
 * project the function is deployed to. A phone with no baked-in URL uses the
 * server saved under 歯車 → ふたりで共有.
 */
export function salonRelayTarget(): { endpoint: string; anonKey: string } | null {
  const builtin = builtinServer();
  const saved = getSyncView();
  const raw = builtin.url || saved.url;
  const origin = normalizeServerUrl(raw);
  const anonKey = (builtin.url ? builtin.anonKey : saved.anonKey).trim();
  if (!origin || !anonKey) return null;
  return { endpoint: `${origin}/functions/v1/salon-availability`, anonKey };
}

async function postRelay(payload: unknown): Promise<unknown> {
  const target = salonRelayTarget();
  if (!target) throw new SalonRelayError('config');
  let response: Response;
  try {
    response = await fetch(target.endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        apikey: target.anonKey,
        Authorization: `Bearer ${target.anonKey}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new SalonRelayError('upstream');
  }
  if (!response.ok) throw new SalonRelayError('upstream');
  try {
    return await response.json();
  } catch {
    throw new SalonRelayError('upstream');
  }
}

export function loadAvailability(salonId: string, choice: CouponChoice, refresh = false, week = 0): Promise<AvailabilityBody> {
  const safeWeek = Number.isInteger(week) && week >= 0 && week <= SALON_WEEK_MAX ? week : 0;
  const flightKey = availabilityKey(salonId, choice.couponId, safeWeek);
  if (!refresh) {
    const cached = readCachedAvailability(salonId, choice.couponId, safeWeek);
    if (cached) return Promise.resolve(cached);
  }
  const existing = inflightAvailability.get(flightKey);
  if (existing) return existing;
  const promise = postRelay({
    action: 'availability',
    salon: salonId,
    couponId: choice.couponId,
    couponName: choice.name,
    refresh,
    week: safeWeek,
  })
    .then((body) => {
      const parsed = asAvailability(body, salonId, choice.couponId, safeWeek);
      const file = loadCache();
      file.availability[flightKey] = parsed;
      writeCache(file);
      return parsed;
    })
    .finally(() => {
      if (inflightAvailability.get(flightKey) === promise) inflightAvailability.delete(flightKey);
    });
  inflightAvailability.set(flightKey, promise);
  return promise;
}

export function readCachedCoupons(salonId: string): CouponsBody | null {
  const body = loadCache().coupons[salonId];
  if (!body || body.salon !== salonId || !fresh(body.fetchedAt)) return null;
  return body;
}

export function loadCoupons(salonId: string): Promise<CouponsBody> {
  const cached = readCachedCoupons(salonId);
  if (cached) return Promise.resolve(cached);
  const existing = inflightCoupons.get(salonId);
  if (existing) return existing;
  const promise = postRelay({ action: 'coupons', salon: salonId })
    .then((body) => {
      const parsed = asCoupons(body, salonId);
      const file = loadCache();
      file.coupons[salonId] = parsed;
      writeCache(file);
      return parsed;
    })
    .finally(() => {
      if (inflightCoupons.get(salonId) === promise) inflightCoupons.delete(salonId);
    });
  inflightCoupons.set(salonId, promise);
  return promise;
}
