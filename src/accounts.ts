import type { Account } from './types';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*-_?';
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

function safeId(id: unknown, fallback: string): string {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return cleaned || fallback;
}

function randomIndex(modulo: number): number {
  const limit = Math.floor(0x1_0000_0000 / modulo) * modulo;
  const buf = new Uint32Array(1);
  let value = 0;
  do {
    crypto.getRandomValues(buf);
    value = buf[0]!;
  } while (value >= limit);
  return value % modulo;
}

function pick(alphabet: string): string {
  return alphabet[randomIndex(alphabet.length)]!;
}

/** 16 characters by default, with at least one letter, digit, and symbol. */
export function generatePassword(length = 16): string {
  const size = Math.min(64, Math.max(12, Math.floor(length) || 16));
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < size) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    const swap = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = swap;
  }
  return chars.join('');
}

export function accountMatches(account: Account, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase('ja-JP');
  if (!needle) return true;
  return account.service.toLocaleLowerCase('ja-JP').includes(needle) || account.userId.toLocaleLowerCase('ja-JP').includes(needle);
}

/** Import boundary. Passwords keep surrounding spaces; empty service names are dropped. */
export function sanitizeAccount(raw: unknown, index: number): Account | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<Account>;
  const service = String(row.service ?? '').trim().slice(0, 80);
  if (!service) return null;
  const now = Date.now();
  return {
    id: safeId(row.id, `acct_${index}`),
    service,
    userId: typeof row.userId === 'string' ? row.userId.trim().slice(0, 320) : '',
    password: typeof row.password === 'string' ? row.password.slice(0, 1024) : '',
    url: typeof row.url === 'string' ? row.url.trim().slice(0, 2000) : '',
    note: typeof row.note === 'string' ? row.note.trim().slice(0, 4000) : '',
    createdAt: typeof row.createdAt === 'number' && Number.isFinite(row.createdAt) ? row.createdAt : now,
    updatedAt: typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : now,
    shared: row.shared === true,
  };
}

/** http(s) only. A bare host gets https. Other schemes, including javascript:, are dropped. */
export function openableUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^\s*javascript:/i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}
