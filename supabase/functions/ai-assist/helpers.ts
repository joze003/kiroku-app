export interface AiFieldDef {
  id: string;
  label: string;
  type: string;
  options?: string[];
  unit?: string;
  withTime?: boolean;
}

export interface AiCategoryDef {
  id: string;
  name: string;
  fields: AiFieldDef[];
}

export interface AiCandidate {
  categoryId: string;
  title: string;
  values: Record<string, string | number | boolean>;
  summary: string;
}

export interface AiQaEntry {
  entryId: string;
  categoryName: string;
  date: string;
  deadline?: string;
  completed?: boolean;
  title: string;
  excerpt: string;
}

export interface AiQaMatch {
  entryId: string;
  reason: string;
}

export interface AiQaResult {
  answer: string;
  matches: AiQaMatch[];
}

export interface FetchedUrlInfo {
  url: string;
  ok: boolean;
  title?: string;
  description?: string;
  text?: string;
  reason?: string;
}

const URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/gi;
const TRAILING_PUNCT_RE = /[.,;:!?)\]】。、」』）＞》・]+$/;

/** Extract unique http(s) URLs from free text, up to `max`. */
export function extractUrls(text: string, max = 5): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of text.matchAll(URL_RE)) {
    const cleaned = match[0].replace(TRAILING_PUNCT_RE, '');
    if (!cleaned || seen.has(cleaned)) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      seen.add(cleaned);
      out.push(parsed.toString());
      if (out.length >= max) break;
    } catch {
      /* ignore malformed URL */
    }
  }
  return out;
}

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!bare.includes(':')) return false;
  if (bare === '::' || bare === '::1' || bare === '0:0:0:0:0:0:0:1') return true;
  if (bare.startsWith('::ffff:')) {
    const v4 = bare.slice(7);
    if (isPrivateIpv4(v4)) return true;
  }
  if (/^(fc|fd)[0-9a-f]{0,2}:/i.test(bare)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(bare)) return true;
  return false;
}

/** SSRF guard: allow only public http(s) URLs with non-private hostnames. */
export function isSafePublicUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return false;
  }
  // Reject integer / hex IP obfuscations like 2130706433 or 0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return false;
  if (isPrivateIpv4(host)) return false;
  if (isPrivateIpv6(host)) return false;
  return true;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function metaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`, 'i'),
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) return decodeEntities(m[1]).replace(/\s+/g, ' ').trim();
  }
  return '';
}

/** Extract title, meta description, and compact plain text from HTML. */
export function extractHtmlSummary(html: string, maxText = 3000): { title: string; description: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch?.[1] ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const ogTitle = metaContent(html, 'og:title');
  const title = (rawTitle || ogTitle).slice(0, 200);
  const description = (metaContent(html, 'description') || metaContent(html, 'og:description')).slice(0, 400);
  const stripped = html
    .replace(/<(script|style|noscript|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(stripped).replace(/\s+/g, ' ').trim().slice(0, maxText);
  return { title, description, text };
}

/** Unwrap markdown code fences if a model returns them around JSON. */
export function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function findUrlFieldId(category: AiCategoryDef): string | null {
  const exact = category.fields.find((f) => f.type === 'text' && /url|リンク|link/i.test(`${f.id} ${f.label}`));
  if (exact) return exact.id;
  const memo = category.fields.find((f) => f.type === 'text' && /メモ|備考|note|memo/i.test(`${f.id} ${f.label}`));
  if (memo) return memo.id;
  return category.fields.find((f) => f.type === 'text')?.id ?? null;
}

function findTitleFieldId(category: AiCategoryDef): string | null {
  return category.fields.find((f) => f.type === 'text' && !/url|リンク|link|メモ|備考|note|memo/i.test(`${f.id} ${f.label}`))?.id
    ?? category.fields.find((f) => f.type === 'text')?.id
    ?? null;
}

function coerceFieldValue(field: AiFieldDef, raw: unknown): string | number | boolean | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (field.type === 'number' || field.type === 'rating') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
    if (!Number.isFinite(n)) return undefined;
    return field.type === 'rating' ? Math.max(1, Math.min(5, Math.round(n))) : n;
  }
  if (field.type === 'checkbox') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') return raw === 'true' || raw === '1';
    return undefined;
  }
  if (field.type === 'date' || field.type === 'deadline') {
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return field.withTime ? s.slice(0, 16) : s.slice(0, 10);
    return undefined;
  }
  return String(raw).trim().slice(0, 2000);
}

/** Normalize Gemini extract JSON and ensure failed URLs still become editable fallback drafts. */
export function normalizeExtractCandidates(
  raw: unknown,
  categories: AiCategoryDef[],
  fetchedUrls: FetchedUrlInfo[] = [],
): AiCandidate[] {
  if (!categories.length) return [];
  const byId = new Map(categories.map((c) => [c.id, c]));
  const fallbackCategory = categories[0];
  const rawList =
    raw && typeof raw === 'object' && Array.isArray((raw as { candidates?: unknown }).candidates)
      ? ((raw as { candidates: unknown[] }).candidates)
      : Array.isArray(raw)
        ? raw
        : [];

  const candidates: AiCandidate[] = [];
  for (const item of rawList.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const catId = typeof obj.categoryId === 'string' && byId.has(obj.categoryId) ? obj.categoryId : fallbackCategory.id;
    const category = byId.get(catId) ?? fallbackCategory;
    const rawValues = obj.values && typeof obj.values === 'object' ? (obj.values as Record<string, unknown>) : {};
    const values: Record<string, string | number | boolean> = {};
    for (const field of category.fields) {
      if (!(field.id in rawValues)) continue;
      const coerced = coerceFieldValue(field, rawValues[field.id]);
      if (coerced !== undefined) values[field.id] = coerced;
    }
    const titleFieldId = findTitleFieldId(category);
    const title =
      (typeof obj.title === 'string' && obj.title.trim()) ||
      (titleFieldId && typeof values[titleFieldId] === 'string' ? String(values[titleFieldId]) : '') ||
      category.name;
    if (titleFieldId && !values[titleFieldId]) values[titleFieldId] = title;
    const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 200) : '';
    candidates.push({ categoryId: category.id, title: title.slice(0, 120), values, summary });
  }

  // Ensure any failed URL that Gemini omitted still appears as a fallback candidate with its URL pre-filled.
  const allValuesText = JSON.stringify(candidates);
  for (const info of fetchedUrls) {
    if (info.ok) continue;
    if (allValuesText.includes(info.url)) continue;
    const couponCat = categories.find((c) => /クーポン|coupon|買い物|メモ|やること/i.test(c.name)) ?? fallbackCategory;
    const values: Record<string, string | number | boolean> = {};
    const urlFieldId = findUrlFieldId(couponCat);
    if (urlFieldId) values[urlFieldId] = info.url;
    let hostLabel = info.url;
    try {
      hostLabel = new URL(info.url).hostname;
    } catch {
      /* keep raw */
    }
    const title = `リンク（${hostLabel}）`;
    const titleFieldId = findTitleFieldId(couponCat);
    if (titleFieldId && titleFieldId !== urlFieldId) values[titleFieldId] = title;
    candidates.push({
      categoryId: couponCat.id,
      title,
      values,
      summary: 'ページの中身を取得できなかったため、URLのみ下書きに入れたよ',
    });
  }

  return candidates;
}

/** Normalize Gemini QA response and drop any hallucinated entry IDs. */
export function normalizeQaResponse(raw: unknown, validEntryIds: Set<string>): AiQaResult {
  if (!raw || typeof raw !== 'object') {
    return { answer: 'うまく答えを作れなかったよ。聞き方を変えて試してみてね。', matches: [] };
  }
  const obj = raw as Record<string, unknown>;
  const answer =
    typeof obj.answer === 'string' && obj.answer.trim()
      ? obj.answer.trim().slice(0, 1000)
      : '該当しそうな記録を確認してみてね。';
  const rawMatches = Array.isArray(obj.matches) ? obj.matches : [];
  const seen = new Set<string>();
  const matches: AiQaMatch[] = [];
  for (const item of rawMatches) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const entryId = typeof m.entryId === 'string' ? m.entryId.trim() : '';
    if (!entryId || !validEntryIds.has(entryId) || seen.has(entryId)) continue;
    seen.add(entryId);
    const reason = typeof m.reason === 'string' ? m.reason.trim().slice(0, 160) : '';
    matches.push({ entryId, reason });
    if (matches.length >= 12) break;
  }
  return { answer, matches };
}
