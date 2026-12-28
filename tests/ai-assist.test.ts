import { describe, expect, it } from 'vitest';
import {
  extractHtmlSummary,
  extractUrls,
  isSafePublicUrl,
  normalizeExtractCandidates,
  normalizeQaResponse,
  stripJsonFence,
} from '../supabase/functions/ai-assist/helpers';
import {
  buildEntryFromCandidate,
  buildQaEntries,
  filterPublicCategories,
  remapCandidateCategory,
} from '../src/ai';
import { parseHash } from '../src/router';
import type { Category, Entry } from '../src/types';

const couponCat: Category = {
  id: 'cat_coupon',
  name: 'クーポン',
  icon: '🎫',
  color: '#C97B4A',
  secret: false,
  sort: 1,
  history: true,
  fields: [
    { id: 'name', label: '店名・内容', type: 'text', required: true },
    { id: 'due', label: '期限', type: 'deadline' },
    { id: 'url', label: 'URL', type: 'text' },
    { id: 'memo', label: 'メモ', type: 'text' },
  ],
};

const todoCat: Category = {
  id: 'cat_todo',
  name: 'やること',
  icon: '✅',
  color: '#81B29A',
  secret: false,
  sort: 2,
  history: true,
  fields: [
    { id: 'title', label: '内容', type: 'text', required: true },
    { id: 'limit', label: '期限', type: 'deadline' },
    { id: 'note', label: 'メモ', type: 'text' },
  ],
};

const secretCat: Category = {
  id: 'cat_accounts',
  name: 'アカウント',
  icon: '🔑',
  color: '#6D6875',
  secret: true,
  sort: 99,
  fields: [
    { id: 'service', label: 'サービス', type: 'text' },
    { id: 'password', label: 'パスワード', type: 'text' },
  ],
};

describe('ai-assist edge helpers', () => {
  it('extracts unique http(s) URLs and trims trailing punctuation', () => {
    const text =
      'モス https://sbg.jp/abc123。あと https://example.com/p?x=1) と重複 https://sbg.jp/abc123 そして ftp://bad.example/file';
    expect(extractUrls(text)).toEqual(['https://sbg.jp/abc123', 'https://example.com/p?x=1']);
  });

  it('enforces SSRF protection on private, loopback, link-local, and non-http URLs', () => {
    expect(isSafePublicUrl('https://sbg.jp/coupon/1')).toBe(true);
    expect(isSafePublicUrl('http://example.com/path')).toBe(true);

    expect(isSafePublicUrl('http://localhost:3000')).toBe(false);
    expect(isSafePublicUrl('http://127.0.0.1/admin')).toBe(false);
    expect(isSafePublicUrl('http://10.0.0.1/')).toBe(false);
    expect(isSafePublicUrl('http://172.16.5.4/')).toBe(false);
    expect(isSafePublicUrl('http://192.168.1.10/')).toBe(false);
    expect(isSafePublicUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafePublicUrl('http://[::1]/')).toBe(false);
    expect(isSafePublicUrl('http://[fe80::1]/')).toBe(false);
    expect(isSafePublicUrl('http://[fc00::1]/')).toBe(false);
    expect(isSafePublicUrl('http://2130706433/')).toBe(false);
    expect(isSafePublicUrl('https://user:pass@example.com/')).toBe(false);
    expect(isSafePublicUrl('file:///etc/passwd')).toBe(false);
  });

  it('extracts title, meta description, and clean text from HTML', () => {
    const html = `<!doctype html><html><head>
      <title>モスバーガー &amp; クーポン</title>
      <meta name="description" content="2027年1月31日まで有効">
      <style>body{color:red}</style>
    </head><body><script>alert(1)</script><h1>バーガー無料券</h1><p>店頭提示</p></body></html>`;
    const summary = extractHtmlSummary(html);
    expect(summary.title).toBe('モスバーガー & クーポン');
    expect(summary.description).toBe('2027年1月31日まで有効');
    expect(summary.text).toContain('バーガー無料券');
    expect(summary.text).not.toContain('alert(1)');
    expect(summary.text).not.toContain('color:red');
  });

  it('unwraps markdown JSON fences when present', () => {
    expect(stripJsonFence('```json\n{"ok":true}\n```')).toBe('{"ok":true}');
  });

  it('normalizes extract candidates and adds fallback drafts for failed URLs', () => {
    const cats = filterPublicCategories([couponCat, todoCat]);
    const candidates = normalizeExtractCandidates(
      {
        candidates: [
          {
            categoryId: 'cat_coupon',
            title: 'モスバーガー無料券',
            values: { name: 'モスバーガー無料券', due: '2027-01-31', url: 'https://sbg.jp/ok' },
            summary: 'LINEクーポン',
          },
        ],
      },
      cats,
      [
        { url: 'https://sbg.jp/ok', ok: true, title: 'MOS' },
        { url: 'https://sbg.jp/login-required', ok: false, reason: 'http_403' },
      ],
    );
    expect(candidates).toHaveLength(2);
    expect(candidates[0].values.due).toBe('2027-01-31');
    expect(candidates[1].values.url).toBe('https://sbg.jp/login-required');
  });

  it('drops hallucinated entryIds from QA matches', () => {
    const res = normalizeQaResponse(
      {
        answer: '1件見つかったよ',
        matches: [
          { entryId: 'e_1', reason: '今月末期限' },
          { entryId: 'e_fake', reason: '存在しないID' },
          { entryId: 'e_1', reason: '重複' },
        ],
      },
      new Set(['e_1']),
    );
    expect(res.answer).toBe('1件見つかったよ');
    expect(res.matches).toEqual([{ entryId: 'e_1', reason: '今月末期限' }]);
  });
});

describe('ai client secret protection & entry building', () => {
  it('excludes secret categories and secret entries from AI payloads', () => {
    const publicCats = filterPublicCategories([couponCat, secretCat]);
    expect(publicCats.map((c) => c.id)).toEqual(['cat_coupon']);

    const entries: Entry[] = [
      {
        id: 'e_pub',
        categoryId: 'cat_coupon',
        createdAt: 1000,
        updatedAt: 2000,
        pinned: false,
        values: { name: 'モス', due: '2027-01-31' },
      },
      {
        id: 'e_sec',
        categoryId: 'cat_accounts',
        createdAt: 1000,
        updatedAt: 3000,
        pinned: false,
        values: { service: 'Bank', password: 'secret-password' },
      },
    ];
    const qaEntries = buildQaEntries([couponCat, secretCat], entries);
    expect(qaEntries.map((e) => e.entryId)).toEqual(['e_pub']);
    expect(JSON.stringify(qaEntries)).not.toContain('secret-password');
  });

  it('remaps candidate values cleanly across categories and builds a valid Entry', () => {
    const remapped = remapCandidateCategory(
      {
        categoryId: 'cat_coupon',
        title: '参観日',
        values: { name: '参観日', due: '2027-01-08', memo: '上履き持参' },
        summary: '',
      },
      couponCat,
      todoCat,
    );
    expect(remapped.categoryId).toBe('cat_todo');
    expect(remapped.values.title).toBe('参観日');
    expect(remapped.values.limit).toBe('2027-01-08');
    expect(remapped.values.note).toBe('上履き持参');

    const entry = buildEntryFromCandidate(remapped, todoCat, 1700000000000);
    expect(entry.categoryId).toBe('cat_todo');
    expect(entry.pinned).toBe(false);
    expect(entry.completed).toBe(false);
    expect(entry.values.title).toBe('参観日');
    expect(entry.values.limit).toBe('2027-01-08');
  });

  it('parses #/ai-capture route', () => {
    expect(parseHash('#/ai-capture')).toEqual({ name: 'ai-capture' });
  });
});
