import { describe, expect, it } from 'vitest';
import { accountMatches, generatePassword, openableUrl, sanitizeAccount } from '../src/accounts';
import { accountRestoreNote, openBackup } from '../src/backup';
import { BackupFormatError, importAesKey, sealWithPassphrase } from '../src/crypto';
import { parseHash } from '../src/router';
import type { Account, BackupPlain } from '../src/types';
import { decryptAccount, encryptAccount } from '../src/vault';

const account: Account = {
  id: 'acct_1',
  service: '配信サービス',
  userId: '  stream@example.com  ',
  password: '  Secret@Pass9  ',
  url: ' https://watch.example/login ',
  note: ' 視聴メモABC ',
  createdAt: 10,
  updatedAt: 20,
};

describe('account vault at rest', () => {
  it('encrypts the whole payload so IndexedDB would only see id, iv, and ct', async () => {
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const stored = await encryptAccount(
      { ...account, userId: 'stream@example.com', password: 'Secret@Pass9', note: '視聴メモABC', url: 'https://watch.example/login' },
      key,
    );
    expect(Object.keys(stored).sort()).toEqual(['ct', 'id', 'iv']);
    const json = JSON.stringify(stored);
    expect(json).not.toContain('配信サービス');
    expect(json).not.toContain('stream@example.com');
    expect(json).not.toContain('Secret@Pass9');
    expect(json).not.toContain('視聴メモABC');
    expect(json).not.toContain('watch.example');
    expect(json).not.toContain('"password"');
    expect(json).not.toContain('"service"');
    const opened = await decryptAccount(stored, key);
    expect(opened.service).toBe('配信サービス');
    expect(opened.password).toBe('Secret@Pass9');
    expect(opened.userId).toBe('stream@example.com');
    expect(opened.note).toBe('視聴メモABC');
    const other = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    await expect(decryptAccount(stored, other)).rejects.toThrow();
    const again = await encryptAccount(opened, key);
    expect(again.ct).not.toBe(stored.ct);
    const rewrapped = await encryptAccount(opened, other);
    expect((await decryptAccount(rewrapped, other)).password).toBe('Secret@Pass9');
    await expect(decryptAccount(rewrapped, key)).rejects.toThrow();
  });
});

describe('account backup', () => {
  it('round-trips accounts and still opens a backup that has no accounts section', async () => {
    const legacy = {
      magic: 'hibi-note',
      v: 1,
      exportedAt: 5,
      prefs: { idleMs: 1000, hideLockMs: 0 },
      categories: [],
      entries: [],
    };
    const legacySealed = await sealWithPassphrase(legacy, 'backup-phrase', 1_000);
    const legacyOpened = await openBackup(legacySealed, 'backup-phrase');
    expect(legacyOpened.accounts).toBeUndefined();
    expect(accountRestoreNote(legacyOpened.accounts, true)).toBe('');
    expect(accountRestoreNote(legacyOpened.accounts, false)).toContain('空になる');

    const data: BackupPlain = {
      magic: 'hibi-note',
      v: 1,
      exportedAt: 5,
      prefs: { idleMs: 1000, hideLockMs: 0 },
      categories: [],
      entries: [],
      accounts: [
        account,
        { ...account, id: 'acct_1', service: '重複' },
        { ...account, id: 'acct_blank', service: '   ', password: 'nope@nope' },
        { ...account, id: 'acct_2', service: '銀行', userId: '00998877', password: 'Bank#Key88', url: '', note: '' },
      ],
    };
    const sealed = await sealWithPassphrase(data, 'backup-phrase', 1_000);
    expect(sealed).not.toContain('配信サービス');
    expect(sealed).not.toContain('stream@example.com');
    expect(sealed).not.toContain('Secret@Pass9');
    expect(sealed).not.toContain('視聴メモABC');
    expect(sealed).not.toContain('Bank#Key88');
    const opened = await openBackup(sealed, 'backup-phrase');
    expect(opened.accounts?.map((item) => item.id)).toEqual(['acct_1', 'acct_2']);
    expect(opened.accounts?.[0]?.password).toBe('  Secret@Pass9  ');
    expect(opened.accounts?.[0]?.userId).toBe('stream@example.com');
    expect(opened.accounts?.[0]?.url).toBe('https://watch.example/login');
    expect(opened.accounts?.[0]?.note).toBe('視聴メモABC');
    expect(accountRestoreNote(opened.accounts, true)).toBe('アカウント帳は2件に置き換わるよ。');

    const empty = await sealWithPassphrase({ ...data, accounts: [] }, 'backup-phrase', 1_000);
    expect((await openBackup(empty, 'backup-phrase')).accounts).toEqual([]);
    const broken = await sealWithPassphrase({ ...data, accounts: null }, 'backup-phrase', 1_000);
    await expect(openBackup(broken, 'backup-phrase')).rejects.toBeInstanceOf(BackupFormatError);
  });
});

describe('account helpers', () => {
  it('searches service and user id only, and builds a mixed password', () => {
    const clean = sanitizeAccount(account, 0)!;
    expect(accountMatches(clean, '配信')).toBe(true);
    expect(accountMatches(clean, 'STREAM@')).toBe(true);
    expect(accountMatches(clean, 'Secret@Pass9')).toBe(false);
    expect(accountMatches(clean, '視聴メモ')).toBe(false);
    expect(accountMatches(clean, 'watch.example')).toBe(false);
    expect(accountMatches(clean, '   ')).toBe(true);
    expect(sanitizeAccount({ service: '  ' }, 3)).toBeNull();
    expect(clean.shared).toBe(false);
    expect(sanitizeAccount({ ...account, shared: true }, 0)?.shared).toBe(true);
    expect(openableUrl('https://watch.example/login')).toBe('https://watch.example/login');
    expect(openableUrl('watch.example/login')).toBe('https://watch.example/login');
    expect(openableUrl('javascript:alert(1)')).toBeNull();

    const passwords = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const password = generatePassword();
      expect(password).toHaveLength(16);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[2-9]/);
      expect(password).toMatch(/[!@#$%&*\-_?]/);
      expect(password).not.toMatch(/[01OlI]/);
      passwords.add(password);
    }
    expect(passwords.size).toBeGreaterThan(1);
    expect(generatePassword(4)).toHaveLength(12);
    expect(generatePassword(80)).toHaveLength(64);
  });

  it('routes the vault', () => {
    expect(parseHash('#/accounts')).toEqual({ name: 'accounts' });
    expect(parseHash('#/accounts/new')).toEqual({ name: 'account-new' });
    expect(parseHash('#/accounts/acct_1')).toEqual({ name: 'account-edit', id: 'acct_1' });
    expect(parseHash('#/menu')).toEqual({ name: 'menu' });
  });
});
