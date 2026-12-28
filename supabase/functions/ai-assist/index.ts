import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.86.0';
import {
  extractHtmlSummary,
  extractUrls,
  isSafePublicUrl,
  normalizeExtractCandidates,
  normalizeQaResponse,
  stripJsonFence,
  type AiCategoryDef,
  type AiQaEntry,
  type FetchedUrlInfo,
} from './helpers.ts';

/**
 * ぴぴのーと AI アシスト（Gemini API 無料枠対応）。
 * verify_jwt = false（CORS preflight 用）。関数内で Supabase ユーザー JWT を検証する。
 *
 * POST { action: 'extract', text, images, categories, today } + Authorization: Bearer <JWT>
 * POST { action: 'qa', question, entries, today } + Authorization: Bearer <JWT>
 */

const PAGE_ORIGINS = new Set([
  'https://joze003.github.io',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]);

const MAX_BODY_CHARS = 6_000_000;
const MAX_IMAGES = 4;
const MAX_IMAGE_B64 = 2_000_000;
const MAX_URLS = 5;
const URL_TIMEOUT_MS = 6000;
const URL_MAX_BYTES = 200 * 1024;
const FETCH_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

type Body = {
  action?: unknown;
  text?: unknown;
  images?: unknown;
  categories?: unknown;
  today?: unknown;
  question?: unknown;
  entries?: unknown;
};

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && PAGE_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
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
  return origin !== null && !PAGE_ORIGINS.has(origin);
}

function env(name: string): string {
  return (Deno.env.get(name) ?? '').trim();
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

async function geminiApiKey(admin: SupabaseClient): Promise<string> {
  const fromEnv = env('GEMINI_API_KEY');
  if (fromEnv) return fromEnv;
  try {
    const { data, error } = await admin.rpc('get_push_secret', { secret_name: 'GEMINI_API_KEY' });
    if (!error && typeof data === 'string' && data.trim()) return data.trim();
  } catch {
    /* fall through to missing key error */
  }
  return '';
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remain = maxBytes - total;
      const slice = value.byteLength > remain ? value.subarray(0, remain) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (value.byteLength > remain) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function fetchPublicUrl(rawUrl: string): Promise<FetchedUrlInfo> {
  if (!isSafePublicUrl(rawUrl)) {
    return { url: rawUrl, ok: false, reason: 'blocked' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), URL_TIMEOUT_MS);
  try {
    let currentUrl = rawUrl;
    let response: Response | null = null;
    for (let hops = 0; hops < 4; hops += 1) {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': FETCH_UA,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'Accept-Language': 'ja,en;q=0.5',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl).toString();
        if (!isSafePublicUrl(nextUrl)) return { url: rawUrl, ok: false, reason: 'blocked' };
        currentUrl = nextUrl;
        continue;
      }
      break;
    }
    if (!response || !response.ok) {
      return { url: rawUrl, ok: false, reason: `http_${response?.status ?? 0}` };
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (contentType && !contentType.includes('text/') && !contentType.includes('html') && !contentType.includes('xml') && !contentType.includes('json')) {
      return { url: rawUrl, ok: false, reason: 'non_text' };
    }
    const body = await readLimitedText(response, URL_MAX_BYTES);
    const summary = extractHtmlSummary(body, 2500);
    if (!summary.title && !summary.description && summary.text.length < 20) {
      return { url: rawUrl, ok: false, reason: 'empty' };
    }
    return {
      url: rawUrl,
      ok: true,
      title: summary.title,
      description: summary.description,
      text: summary.text,
    };
  } catch {
    return { url: rawUrl, ok: false, reason: 'fetch_failed' };
  } finally {
    clearTimeout(timer);
  }
}

function geminiEndpoint(model: string, apiKey: string): string {
  const encodedModel = encodeURIComponent(model);
  const encodedKey = encodeURIComponent(apiKey);
  if (apiKey.startsWith('AQ.')) {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodedModel}:generateContent?key=${encodedKey}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent?key=${encodedKey}`;
}

async function callGemini(apiKey: string, parts: unknown[], systemInstruction: string): Promise<unknown> {
  const model = env('GEMINI_MODEL') || 'gemini-2.5-flash';
  const endpoint = geminiEndpoint(model, apiKey);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (response.status === 429) {
    throw new Error('rate_limit');
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).replaceAll(apiKey, '[redacted]').slice(0, 300);
    console.error('ai-assist gemini error', response.status, detail);
    throw new Error(`gemini_${response.status}`);
  }
  const payload = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text.trim()) throw new Error('gemini_empty');
  return JSON.parse(stripJsonFence(text));
}

function sanitizeCategories(raw: unknown): AiCategoryDef[] {
  if (!Array.isArray(raw)) return [];
  const out: AiCategoryDef[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (c.secret === true) continue;
    const id = typeof c.id === 'string' ? c.id.trim().slice(0, 80) : '';
    const name = typeof c.name === 'string' ? c.name.trim().slice(0, 80) : '';
    if (!id || !name) continue;
    const rawFields = Array.isArray(c.fields) ? c.fields : [];
    const fields = rawFields
      .slice(0, 20)
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
      .map((f) => ({
        id: typeof f.id === 'string' ? f.id.trim().slice(0, 80) : '',
        label: typeof f.label === 'string' ? f.label.trim().slice(0, 80) : '',
        type: typeof f.type === 'string' ? f.type.trim().slice(0, 30) : 'text',
        options: Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === 'string').slice(0, 30) : undefined,
        unit: typeof f.unit === 'string' ? f.unit.slice(0, 20) : undefined,
        withTime: typeof f.withTime === 'boolean' ? f.withTime : undefined,
      }))
      .filter((f) => f.id && f.label);
    out.push({ id, name, fields });
  }
  return out;
}

function sanitizeImages(raw: unknown): { mimeType: string; data: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { mimeType: string; data: string }[] = [];
  for (const item of raw.slice(0, MAX_IMAGES)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const mimeType = typeof obj.mimeType === 'string' && /^image\/(jpeg|png|webp|gif)$/i.test(obj.mimeType)
      ? obj.mimeType
      : 'image/jpeg';
    const data = typeof obj.data === 'string' ? obj.data.trim() : '';
    if (!data || data.length > MAX_IMAGE_B64) continue;
    out.push({ mimeType, data });
  }
  return out;
}

function sanitizeQaEntries(raw: unknown): AiQaEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AiQaEntry[] = [];
  for (const item of raw.slice(0, 300)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    if (e.secret === true) continue;
    const entryId = typeof e.entryId === 'string' ? e.entryId.trim().slice(0, 80) : '';
    if (!entryId) continue;
    out.push({
      entryId,
      categoryName: typeof e.categoryName === 'string' ? e.categoryName.slice(0, 60) : '',
      date: typeof e.date === 'string' ? e.date.slice(0, 20) : '',
      deadline: typeof e.deadline === 'string' && e.deadline ? e.deadline.slice(0, 20) : undefined,
      completed: typeof e.completed === 'boolean' ? e.completed : undefined,
      title: typeof e.title === 'string' ? e.title.slice(0, 120) : '',
      excerpt: typeof e.excerpt === 'string' ? e.excerpt.slice(0, 300) : '',
    });
  }
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers = corsHeaders(origin);
  if (rejectOrigin(origin)) return json({ error: 'origin' }, 403, headers);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, headers);

  let body: Body;
  try {
    const rawText = await req.text();
    if (rawText.length > MAX_BODY_CHARS) return json({ error: '送信データが大きすぎます' }, 413, headers);
    body = rawText ? (JSON.parse(rawText) as Body) : {};
  } catch {
    return json({ error: 'リクエストの形式が正しくありません' }, 400, headers);
  }

  try {
    await requireUser(req);
    const admin = adminClient();
    const apiKey = await geminiApiKey(admin);
    if (!apiKey) {
      return json({ error: 'AIのAPIキー（GEMINI_API_KEY）がまだ設定されていないよ' }, 503, headers);
    }

    const today = typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
      ? body.today
      : new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

    if (body.action === 'extract') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 8000) : '';
      const images = sanitizeImages(body.images);
      const categories = sanitizeCategories(body.categories);
      if (!categories.length) {
        return json({ error: '対象となるカテゴリがありません' }, 400, headers);
      }
      if (!text && !images.length) {
        return json({ error: '画像・URL・メモのいずれかを入力してね' }, 400, headers);
      }

      const urls = extractUrls(text, MAX_URLS);
      const fetchedUrls = urls.length ? await Promise.all(urls.map((u) => fetchPublicUrl(u))) : [];

      const systemInstruction = [
        'あなたは家族向け記録アプリ「ぴぴのーと」の入力補助AIです。',
        '与えられた画像・メモ・URLページ抜粋から、登録候補を1件〜複数件抽出し、必ず指定のJSON形式で返してください。',
        `今日の日付（日本時間）は ${today} です。「来週金曜」「今月末」などの相対日付は YYYY-MM-DD に変換してください。`,
        '各候補には提供された categories の中から最も適切な categoryId を選び、そのカテゴリの fields の id をキーとして values を埋めてください。',
        'date / deadline 型の値は YYYY-MM-DD（withTime=true の場合のみ YYYY-MM-DDTHH:mm）形式にしてください。',
        'URLが入力に含まれていた場合、その候補のURL項目（またはメモ項目）に元のURLをそのまま入れてください。',
        'ページの取得に失敗したURLでも、URL自体をそのままURL項目に入れた下書き候補を作ってください。',
        '返却JSON形式: {"candidates":[{"categoryId":"...","title":"...","values":{"fieldId":"..."},"summary":"ひとこと補足"}]}',
      ].join('\n');

      const promptLines = [
        '## 利用可能なカテゴリ一覧',
        JSON.stringify(categories),
      ];
      if (text) {
        promptLines.push('## ユーザー入力メモ・URL', text);
      }
      if (fetchedUrls.length) {
        promptLines.push('## URLページ取得結果', JSON.stringify(fetchedUrls));
      }

      const parts: unknown[] = [{ text: promptLines.join('\n\n') }];
      for (const img of images) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }

      const rawResult = await callGemini(apiKey, parts, systemInstruction);
      const candidates = normalizeExtractCandidates(rawResult, categories, fetchedUrls);
      const failedUrls = fetchedUrls.filter((u) => !u.ok).map((u) => u.url);
      return json({ ok: true, candidates, failedUrls }, 200, headers);
    }

    if (body.action === 'qa') {
      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : '';
      const entries = sanitizeQaEntries(body.entries);
      if (!question) {
        return json({ error: '質問を入力してね' }, 400, headers);
      }
      if (!entries.length) {
        return json({ ok: true, answer: '検索できる記録がまだないみたい。', matches: [] }, 200, headers);
      }

      const systemInstruction = [
        'あなたは家族向け記録アプリ「ぴぴのーと」の記録検索AIです。',
        `今日の日付（日本時間）は ${today} です。`,
        'ユーザーの自然な質問に対し、提供された entries の範囲だけをもとに日本語で簡潔・親切に答えてください。',
        '推測や存在しない記録の捏造は禁止です。該当する記録の entryId を matches に挙げ、それぞれ短い reason を付けてください。',
        '返却JSON形式: {"answer":"簡潔な回答","matches":[{"entryId":"...","reason":"該当する理由"}]}',
      ].join('\n');

      const prompt = [
        `## 質問\n${question}`,
        `## 記録一覧（${entries.length}件）\n${JSON.stringify(entries)}`,
      ].join('\n\n');

      const rawResult = await callGemini(apiKey, [{ text: prompt }], systemInstruction);
      const validIds = new Set(entries.map((e) => e.entryId));
      const normalized = normalizeQaResponse(rawResult, validIds);
      return json({ ok: true, ...normalized }, 200, headers);
    }

    return json({ error: '不明なアクションです' }, 400, headers);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'error';
    if (message === 'auth') return json({ error: 'ログインが必要です（設定→ふたりで共有）' }, 401, headers);
    if (message === 'rate_limit') return json({ error: 'AIの利用上限に達したみたい。少し時間をおいて試してね' }, 429, headers);
    return json({ error: 'AIの処理に失敗したよ。もう一度試してね' }, 500, headers);
  }
});
