import type { Account } from './types';

function safeId(id: unknown, fallback: string): string {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return cleaned || fallback;
}
/** Import boundary for old backups. */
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
