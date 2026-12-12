import { b64ToBytes, bufToB64, decryptJson, deriveBits, encryptJson, importAesKey } from '../crypto';
import type { SyncPayload } from './types';
import { SyncError } from './types';

const KEY_CHECK = 'hibi-sync-ok';

export async function coupleKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  if (passphrase.length < 8) throw new SyncError('short', '合言葉は8文字以上にしてね');
  const raw = await deriveBits(passphrase, salt, iterations);
  try {
    const key = await importAesKey(raw.slice());
    return { key, raw };
  } catch (error) {
    raw.fill(0);
    throw error;
  }
}

export async function sealKeyCheck(key: CryptoKey): Promise<{ iv: string; ct: string }> {
  return encryptJson({ v: 1, check: KEY_CHECK }, key);
}

export async function keyCheckMatches(iv: string, ct: string, key: CryptoKey): Promise<boolean> {
  try {
    const opened = await decryptJson<{ check?: string }>(iv, ct, key);
    return opened.check === KEY_CHECK;
  } catch {
    return false;
  }
}

export async function sealSyncPayload(payload: SyncPayload, key: CryptoKey): Promise<{ iv: string; ct: string }> {
  return encryptJson(payload, key);
}

export async function openSyncPayload(iv: string, ct: string, key: CryptoKey): Promise<SyncPayload> {
  const value = await decryptJson<SyncPayload>(iv, ct, key);
  if (!value || typeof value !== 'object' || value.v !== 1) throw new SyncError('payload', '記録の形が読めなかった');
  if (value.kind !== 'category' && value.kind !== 'entry' && value.kind !== 'account' && value.kind !== 'tombstone') {
    throw new SyncError('payload', '記録の形が読めなかった');
  }
  return value;
}

export async function wrapRawKey(raw: Uint8Array, pinKey: CryptoKey): Promise<{ iv: string; ct: string }> {
  return encryptJson(bufToB64(raw), pinKey);
}

export async function unwrapRawKey(iv: string, ct: string, pinKey: CryptoKey): Promise<CryptoKey> {
  const encoded = await decryptJson<string>(iv, ct, pinKey);
  if (typeof encoded !== 'string' || !encoded) throw new SyncError('wrap', '合言葉の鍵をひらけなかった');
  const raw = b64ToBytes(encoded);
  try {
    return await importAesKey(raw);
  } finally {
    raw.fill(0);
  }
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let code = '';
  for (const byte of bytes) code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
  return code;
}

export function normalizeInviteCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z2-9]/g, '');
}

export function normalizeServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}
