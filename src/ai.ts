import { uid } from './html';
import { entrySubtitle, entryTitle, occurredAt, todayISO } from './model';
import { pushRelayTarget } from './push';
import { getSyncView } from './sync/controller';
import { clientFor, sessionAccessToken } from './sync/supabase';
import type { Category, Entry, FieldDef, Value } from './types';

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

export interface AiImagePayload {
  mimeType: string;
  data: string;
  previewUrl: string;
  name: string;
}

export interface AiCandidate {
  categoryId: string;
  title: string;
  values: Record<string, string | number | boolean>;
  summary: string;
}

export interface AiExtractResult {
  candidates: AiCandidate[];
  failedUrls: string[];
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

/** Current JST date as YYYY-MM-DD. */
export function todayJstIso(now = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

/** Strictly exclude secret categories before sending anything to AI. */
export function filterPublicCategories(categories: Category[]): AiCategoryDef[] {
  return categories
    .filter((category) => !category.secret)
    .map((category) => ({
      id: category.id,
      name: category.name,
      fields: category.fields.map((field) => ({
        id: field.id,
        label: field.label,
        type: field.type,
        options: field.options,
        unit: field.unit,
        withTime: field.withTime,
      })),
    }));
}

/** Strictly exclude secret categories and secret entries before sending anything to AI. */
export function buildQaEntries(categories: Category[], entries: Entry[], max = 250): AiQaEntry[] {
  const publicCats = new Map(categories.filter((c) => !c.secret).map((c) => [c.id, c]));
  const eligible = entries
    .filter((entry) => {
      if ((entry as { secret?: boolean }).secret === true) return false;
      return publicCats.has(entry.categoryId);
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);

  return eligible.map((entry) => {
    const category = publicCats.get(entry.categoryId)!;
    const deadlineField = category.fields.find((f) => f.type === 'deadline');
    const deadlineRaw = deadlineField ? entry.values[deadlineField.id] : undefined;
    const deadline = typeof deadlineRaw === 'string' && deadlineRaw ? deadlineRaw.slice(0, 16) : undefined;
    const dateTs = occurredAt(entry, category);
    const date = todayISO(new Date(dateTs));
    const title = entryTitle(entry, category).slice(0, 120);
    const excerptParts: string[] = [];
    const sub = entrySubtitle(entry, category);
    if (sub) excerptParts.push(sub);
    for (const field of category.fields) {
      const val = entry.values[field.id];
      if (typeof val === 'string' && val.trim() && val.trim() !== title && !sub.includes(val.trim())) {
        excerptParts.push(`${field.label}: ${val.trim()}`);
      }
    }
    return {
      entryId: entry.id,
      categoryName: category.name,
      date,
      ...(deadline ? { deadline } : {}),
      ...(category.history ? { completed: !!entry.completed } : {}),
      title,
      excerpt: excerptParts.join(' / ').slice(0, 260),
    };
  });
}

function fieldIsUrl(field: FieldDef): boolean {
  return field.type === 'text' && /url|リンク|link/i.test(`${field.id} ${field.label}`);
}

function fieldIsMemo(field: FieldDef): boolean {
  return field.type === 'text' && /メモ|備考|本文|note|memo/i.test(`${field.id} ${field.label}`);
}

export function primaryTitleField(category: Category): FieldDef | undefined {
  return (
    category.fields.find((f) => f.type === 'text' && !fieldIsUrl(f) && !fieldIsMemo(f)) ??
    category.fields.find((f) => f.type === 'text')
  );
}

/** Preserve title/deadline/date/url/memo when the user switches a candidate's category. */
export function remapCandidateCategory(
  candidate: AiCandidate,
  fromCategory: Category | undefined,
  toCategory: Category,
): AiCandidate {
  const nextValues: Record<string, string | number | boolean> = {};
  const oldValues = candidate.values;

  let extractedDate = '';
  let extractedUrl = '';
  let extractedMemo = '';
  if (fromCategory) {
    for (const f of fromCategory.fields) {
      const v = oldValues[f.id];
      if (typeof v !== 'string' || !v.trim()) continue;
      if ((f.type === 'deadline' || f.type === 'date') && !extractedDate) extractedDate = v.trim();
      else if (fieldIsUrl(f) && !extractedUrl) extractedUrl = v.trim();
      else if (fieldIsMemo(f) && !extractedMemo) extractedMemo = v.trim();
    }
  }
  for (const v of Object.values(oldValues)) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v.trim()) && !extractedUrl) {
      extractedUrl = v.trim();
    }
  }

  const titleField = primaryTitleField(toCategory);
  if (titleField && candidate.title.trim()) {
    nextValues[titleField.id] = candidate.title.trim();
  }
  for (const f of toCategory.fields) {
    if (f.id in oldValues && nextValues[f.id] === undefined) {
      nextValues[f.id] = oldValues[f.id];
      continue;
    }
    if ((f.type === 'deadline' || f.type === 'date') && extractedDate && nextValues[f.id] === undefined) {
      nextValues[f.id] = f.withTime ? extractedDate : extractedDate.slice(0, 10);
    } else if (fieldIsUrl(f) && extractedUrl && nextValues[f.id] === undefined) {
      nextValues[f.id] = extractedUrl;
    } else if (fieldIsMemo(f) && extractedMemo && nextValues[f.id] === undefined) {
      nextValues[f.id] = extractedMemo;
    }
  }
  return {
    ...candidate,
    categoryId: toCategory.id,
    values: nextValues,
  };
}

/** Build a persistable Entry from an edited AI candidate. */
export function buildEntryFromCandidate(candidate: AiCandidate, category: Category, now = Date.now()): Entry {
  const values: Record<string, Value> = {};
  for (const field of category.fields) {
    const raw = candidate.values[field.id];
    if (raw === undefined || raw === null || raw === '') continue;
    if (field.type === 'number' || field.type === 'rating') {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
      if (Number.isFinite(n)) values[field.id] = field.type === 'rating' ? Math.max(1, Math.min(5, Math.round(n))) : n;
    } else if (field.type === 'checkbox') {
      values[field.id] = Boolean(raw);
    } else if (field.type === 'date' || field.type === 'deadline') {
      const s = String(raw).trim();
      if (s) values[field.id] = field.withTime ? s : s.slice(0, 10);
    } else {
      const s = String(raw).trim();
      if (s) values[field.id] = s;
    }
  }
  const titleField = primaryTitleField(category);
  if (titleField && candidate.title.trim() && !values[titleField.id]) {
    values[titleField.id] = candidate.title.trim();
  }
  return {
    id: uid(),
    categoryId: category.id,
    createdAt: now,
    updatedAt: now,
    pinned: false,
    values,
    ...(category.history ? { completed: false } : {}),
  };
}

/** Resize and compress a photo/screenshot client-side so iPhone photos stay lightweight. */
export async function resizeImageFile(file: File, maxEdge = 1280, quality = 0.75): Promise<AiImagePayload> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('画像の読み込みに失敗したよ'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('画像をひらけなかったよ'));
    el.src = dataUrl;
  });

  const { naturalWidth: w, naturalHeight: h } = img;
  const scale = Math.min(1, maxEdge / Math.max(w || 1, h || 1));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画像の変換に失敗したよ');
  ctx.drawImage(img, 0, 0, width, height);

  const compressedUrl = canvas.toDataURL('image/jpeg', quality);
  const comma = compressedUrl.indexOf(',');
  const base64 = comma >= 0 ? compressedUrl.slice(comma + 1) : '';
  if (!base64) throw new Error('画像の変換に失敗したよ');

  return {
    mimeType: 'image/jpeg',
    data: base64,
    previewUrl: compressedUrl,
    name: file.name || 'image.jpg',
  };
}

async function callAiAssist<T>(payload: Record<string, unknown>): Promise<T> {
  const target = pushRelayTarget();
  const view = getSyncView();
  if (!target || !view.url || !view.anonKey) {
    throw new Error('設定の「ふたりで共有」からログインするとAI機能を使えるよ');
  }
  const token = await sessionAccessToken(clientFor(view.url, view.anonKey));
  if (!token) {
    throw new Error('設定の「ふたりで共有」からログインするとAI機能を使えるよ');
  }
  const response = await fetch(`${target.origin}/functions/v1/ai-assist`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      apikey: target.anonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  let body: { error?: unknown } = {};
  try {
    body = (await response.json()) as { error?: unknown };
  } catch {
    /* keep empty */
  }
  if (!response.ok) {
    const serverMessage = typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '';
    throw new Error(serverMessage || 'AIの処理に失敗したよ。もう一度試してね');
  }
  return body as T;
}

export async function requestAiExtract(input: {
  text: string;
  images: AiImagePayload[];
  categories: Category[];
}): Promise<AiExtractResult> {
  const publicCategories = filterPublicCategories(input.categories);
  if (!publicCategories.length) {
    throw new Error('AIに送れるカテゴリ（シークレット以外）がないよ');
  }
  const res = await callAiAssist<{ candidates?: AiCandidate[]; failedUrls?: string[] }>({
    action: 'extract',
    text: input.text,
    images: input.images.map((img) => ({ mimeType: img.mimeType, data: img.data })),
    categories: publicCategories,
    today: todayJstIso(),
  });
  return {
    candidates: Array.isArray(res.candidates) ? res.candidates : [],
    failedUrls: Array.isArray(res.failedUrls) ? res.failedUrls : [],
  };
}

export async function requestAiQa(input: {
  question: string;
  categories: Category[];
  entries: Entry[];
}): Promise<AiQaResult> {
  const entries = buildQaEntries(input.categories, input.entries);
  const res = await callAiAssist<{ answer?: string; matches?: AiQaMatch[] }>({
    action: 'qa',
    question: input.question,
    entries,
    today: todayJstIso(),
  });
  return {
    answer: typeof res.answer === 'string' ? res.answer : '',
    matches: Array.isArray(res.matches) ? res.matches : [],
  };
}
