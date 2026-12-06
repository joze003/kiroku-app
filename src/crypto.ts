export const KDF_ITERATIONS = 210_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function asBuffer(bytes: Uint8Array): BufferSource {
  return bytes as BufferSource;
}

export function bufToB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  const size = 0x2000;
  for (let i = 0; i < bytes.length; i += size) {
    const slice = bytes.subarray(i, i + size);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function deriveBits(secret: string, salt: Uint8Array, iterations = KDF_ITERATIONS): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: asBuffer(salt), iterations, hash: 'SHA-256' },
    material,
    256,
  );
  return new Uint8Array(bits);
}

export async function importAesKey(bits: Uint8Array): Promise<CryptoKey> {
  const copy = new Uint8Array(bits);
  try {
    return await crypto.subtle.importKey('raw', asBuffer(copy), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } finally {
    copy.fill(0);
  }
}

export async function sha256B64(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', asBuffer(bytes));
  return bufToB64(digest);
}

export async function pinMaterial(
  pin: string,
  salt: Uint8Array,
  iterations = KDF_ITERATIONS,
): Promise<{ key: CryptoKey; verifierB64: string }> {
  const bits = await deriveBits(pin, salt, iterations);
  try {
    const verifierB64 = await sha256B64(bits);
    const key = await importAesKey(bits);
    return { key, verifierB64 };
  } finally {
    bits.fill(0);
  }
}

export async function encryptJson(value: unknown, key: CryptoKey): Promise<{ iv: string; ct: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify(value));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asBuffer(iv) }, key, asBuffer(data));
  return { iv: bufToB64(iv), ct: bufToB64(ct) };
}

export async function decryptJson<T>(ivB64: string, ctB64: string, key: CryptoKey): Promise<T> {
  const iv = b64ToBytes(ivB64);
  const ct = b64ToBytes(ctB64);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: asBuffer(iv) }, key, asBuffer(ct));
  return JSON.parse(decoder.decode(plain)) as T;
}

export class PassphraseError extends Error {
  constructor() {
    super('passphrase');
    this.name = 'PassphraseError';
  }
}

export class BackupFormatError extends Error {
  constructor() {
    super('format');
    this.name = 'BackupFormatError';
  }
}

interface SealedFile {
  format: 'hibi-note-backup';
  v: 1;
  kdf: 'PBKDF2-SHA-256';
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
}

export async function sealWithPassphrase(value: unknown, passphrase: string, iterations = KDF_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await deriveBits(passphrase, salt, iterations);
  try {
    const key = await importAesKey(bits);
    const { iv, ct } = await encryptJson(value, key);
    const file: SealedFile = {
      format: 'hibi-note-backup',
      v: 1,
      kdf: 'PBKDF2-SHA-256',
      iterations,
      salt: bufToB64(salt),
      iv,
      ct,
    };
    return JSON.stringify(file);
  } finally {
    bits.fill(0);
  }
}

export async function openWithPassphrase<T>(serialized: string, passphrase: string): Promise<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new BackupFormatError();
  }
  if (!parsed || typeof parsed !== 'object') throw new BackupFormatError();
  const file = parsed as Partial<SealedFile>;
  if (file.format !== 'hibi-note-backup' || file.v !== 1 || file.kdf !== 'PBKDF2-SHA-256') throw new BackupFormatError();
  if (typeof file.salt !== 'string' || typeof file.iv !== 'string' || typeof file.ct !== 'string') throw new BackupFormatError();
  if (typeof file.iterations !== 'number' || file.iterations < 1_000 || file.iterations > 5_000_000) throw new BackupFormatError();
  const bits = await deriveBits(passphrase, b64ToBytes(file.salt), file.iterations);
  try {
    const key = await importAesKey(bits);
    try {
      return await decryptJson<T>(file.iv, file.ct, key);
    } catch {
      throw new PassphraseError();
    }
  } finally {
    bits.fill(0);
  }
}
