import type { Category, Entry, FieldDef, Value } from './types';

export const COLORS = ['#E07A5F', '#F4A261', '#E5989B', '#81B29A', '#7C9CBF', '#C084FC', '#D4A373', '#6D6875'];

const BASE_ICON_OPTIONS: { icon: string; name: string }[] = [
  { icon: '🧾', name: '家電購入' },
  { icon: '☑️', name: 'TODO' },
  { icon: '🍺', name: 'お酒' },
  { icon: '🍷', name: 'ワイン' },
  { icon: '🎤', name: 'カラオケ' },
  { icon: '🎵', name: '音楽' },
  { icon: '💑', name: 'デート' },
  { icon: '🍻', name: '飲み会' },
  { icon: '📅', name: 'イベント' },
  { icon: '🌸', name: '花' },
  { icon: '🌙', name: '夜' },
  { icon: '☕', name: 'コーヒー' },
  { icon: '🍰', name: 'お菓子' },
  { icon: '🍜', name: '麺' },
  { icon: '📚', name: '読書' },
  { icon: '✈️', name: '旅行' },
  { icon: '🎮', name: 'ゲーム' },
  { icon: '🏃', name: '運動' },
  { icon: '💤', name: '睡眠' },
  { icon: '⭐', name: '星' },
  { icon: '📝', name: 'メモ' },
  { icon: '🐾', name: 'ペット' },
  { icon: '💼', name: '仕事' },
  { icon: '🎁', name: '贈り物' },
  { icon: '🍵', name: 'お茶' },
  { icon: '📷', name: '写真' },
];

export const ADDITIONAL_ICON_OPTIONS: { icon: string; name: string }[] = [
  { icon: '🎨', name: '美' },
  { icon: '🎬', name: '映像' },
  { icon: '🍳', name: '料理' },
  { icon: '🚶', name: '散歩' },
  { icon: '🧳', name: '旅' },
  { icon: '🛍️', name: '買い物' },
  { icon: '🧹', name: '掃除' },
  { icon: '📖', name: '読書' },
  { icon: '✏️', name: '勉強' },
  { icon: '💻', name: '仕事' },
  { icon: '🩺', name: '健康' },
  { icon: '💄', name: 'おしゃれ' },
  { icon: '🧸', name: '子ども' },
  { icon: '🌱', name: '植物' },
  { icon: '🎣', name: '釣り' },
  { icon: '🚗', name: '車' },
  { icon: '🛠️', name: '趣味' },
  { icon: '🎲', name: '娯楽' },
  { icon: '🌍', name: '世界' },
  { icon: '⏰', name: '時間' },
];

export const ICON_OPTIONS = [...BASE_ICON_OPTIONS, ...ADDITIONAL_ICON_OPTIONS];
export const ICONS = ICON_OPTIONS.map((option) => option.icon);

export const BUILTINS: Category[] = [
  {
    id: 'cat_alcohol',
    builtin: 'alcohol',
    name: 'お酒',
    icon: '🍺',
    color: '#F4A261',
    secret: false,
    sharing: 'shared',
    sort: 10,
    fields: [
      { id: 'name', label: 'お酒の名前', type: 'text', required: true, quick: true, placeholder: 'ハイボール' },
      {
        id: 'type',
        label: '種類',
        type: 'select',
        options: ['ビール', 'ワイン', '日本酒', '焼酎', 'ウイスキー', 'カクテル', 'ハイボール', 'サワー', 'その他'],
      },
      { id: 'amount', label: '杯数', type: 'number', quick: true, unit: '杯' },
      { id: 'place', label: '場所', type: 'text', placeholder: '家、居酒屋…' },
      { id: 'rating', label: '評価', type: 'rating' },
      { id: 'memo', label: 'メモ', type: 'text', placeholder: 'ひとこと' },
    ],
  },
  {
    id: 'cat_karaoke',
    builtin: 'karaoke',
    name: 'カラオケ',
    icon: '🎤',
    color: '#E5989B',
    secret: false,
    sharing: 'shared',
    sort: 20,
    fields: [
      { id: 'song', label: '曲名', type: 'text', required: true, quick: true, placeholder: '曲名' },
      { id: 'artist', label: 'アーティスト', type: 'text', placeholder: '歌手名' },
      { id: 'status', label: '状態', type: 'select', options: ['歌った', '歌いたい'] },
      { id: 'score', label: '点数', type: 'number', unit: '点' },
      { id: 'memo', label: 'メモ', type: 'text' },
    ],
  },
  {
    id: 'cat_event',
    builtin: 'event',
    name: 'イベント',
    icon: '📅',
    color: '#81B29A',
    secret: false,
    sharing: 'shared',
    sort: 30,
    fields: [
      { id: 'title', label: 'タイトル', type: 'text', required: true, quick: true, placeholder: '同窓会' },
      { id: 'at', label: '日時', type: 'date', withTime: true },
      { id: 'people', label: 'だれと', type: 'text', placeholder: '一緒に行った人' },
      { id: 'memo', label: 'メモ', type: 'text' },
    ],
  },
  {
    id: 'cat_night',
    builtin: 'night',
    name: '夜の記録',
    icon: '🌙',
    color: '#7C6A9A',
    secret: true,
    sharing: 'shared',
    sort: 40,
    fields: [
      { id: 'at', label: '日付', type: 'date' },
      { id: 'count', label: '回数', type: 'number', quick: true, unit: '回' },
      { id: 'memo', label: 'メモ', type: 'text', placeholder: 'ひとこと' },
    ],
  },
  {
    id: 'cat_accounts',
    builtin: 'accounts',
    name: 'アカウント',
    icon: '🔐',
    color: '#6D6875',
    secret: true,
    sharing: 'private',
    updatedAt: 1,
    sort: 50,
    fields: [
      { id: 'service', label: 'サービス名', type: 'text', required: true, quick: true },
      { id: 'userId', label: 'ユーザー名', type: 'text' },
      { id: 'password', label: 'パスワード', type: 'text' },
      { id: 'url', label: 'URL', type: 'text' },
      { id: 'note', label: 'メモ', type: 'text' },
    ],
  },
];

/**
 * private stays on this phone. Anything else, including a missing field, is shared.
 * Seeded categories used to be written as private without a choice; an untouched one
 * (updatedAt still 0) is shared so existing phones are not stuck on that default.
 * Saving 自分だけ sets updatedAt, and that explicit private choice stays.
 */
export function resolveCategorySharing(
  category: Pick<Category, 'sharing'> & Partial<Pick<Category, 'id' | 'builtin' | 'updatedAt'>>,
): 'shared' | 'private' {
  if (category.sharing !== 'private') return 'shared';
  const seed = BUILTINS.find((item) => item.id === category.id);
  if (!seed || category.builtin !== seed.builtin) return 'private';
  if ((category.updatedAt ?? 0) !== 0) return 'private';
  return 'shared';
}

export function isSharedCategory(
  category: (Pick<Category, 'sharing'> & Partial<Pick<Category, 'id' | 'builtin' | 'updatedAt'>>) | undefined,
): boolean {
  return !!category && resolveCategorySharing(category) === 'shared';
}

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeStamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const chars = [...value.trim()];
  return chars.length === 1 ? chars[0] : undefined;
}

export function todayISO(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function nowLocalDatetime(date = new Date()): string {
  return `${todayISO(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseFieldDate(value: string): number {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])).getTime();
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? NaN : parsed;
}

export function dayKey(ts: number): string {
  return todayISO(new Date(ts));
}

export function startOfDay(ts: number): number {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function startOfWeek(ts: number): number {
  const date = new Date(startOfDay(ts));
  const diff = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - diff);
  return date.getTime();
}

export function startOfMonth(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

export function addDays(ts: number, days: number): number {
  const date = new Date(ts);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

export function formatDayHeading(ts: number): string {
  const date = new Date(ts);
  const weekday = new Intl.DateTimeFormat('ja-JP', { weekday: 'short' }).format(date);
  return `${date.getMonth() + 1}月${date.getDate()}日（${weekday}）`;
}

/** 今日 / 昨日, otherwise the calendar day with its weekday. */
export function relativeDayHeading(ts: number, now = Date.now()): string {
  const key = dayKey(ts);
  if (key === todayISO(new Date(now))) return '今日';
  const previous = new Date(now);
  previous.setDate(previous.getDate() - 1);
  if (key === todayISO(previous)) return '昨日';
  return formatDayHeading(ts);
}

export function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit' }).format(ts);
}

export function formatMonth(year: number, month: number): string {
  return `${year}年${month + 1}月`;
}

export function greeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) return 'こんばんは';
  if (hour < 11) return 'おはよう';
  if (hour < 17) return 'こんにちは';
  if (hour < 22) return 'おつかれさま';
  return 'こんばんは';
}

export function fold(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function occurredAt(entry: Entry, category: Category): number {
  const field = category.fields.find((item) => item.type === 'date');
  if (field) {
    const value = entry.values[field.id];
    if (typeof value === 'string' && value) {
      const parsed = parseFieldDate(value);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return entry.createdAt;
}

function formatField(field: FieldDef, value: Value): string {
  if (Array.isArray(value)) return value.join('・');
  if (field.type === 'rating' && typeof value === 'number') {
    const stars = Math.max(0, Math.min(5, Math.round(value)));
    return stars ? '★'.repeat(stars) : '';
  }
  if (field.type === 'number' && typeof value === 'number') return `${value}${field.unit ?? ''}`;
  if (field.type === 'checkbox') return value ? field.label : '';
  if ((field.type === 'date' || field.type === 'deadline') && typeof value === 'string') {
    const ts = parseFieldDate(value);
    if (Number.isNaN(ts)) return value;
    const text = value.includes('T') ? `${formatDayHeading(ts)} ${formatTime(ts)}` : formatDayHeading(ts);
    return field.type === 'deadline' ? `期限 ${text}` : text;
  }
  return String(value);
}

export function entryTitle(entry: Entry, category: Category): string {
  for (const field of category.fields) {
    if (field.type !== 'text') continue;
    const value = entry.values[field.id];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  const numberField = category.fields.find((field) => field.type === 'number' && typeof entry.values[field.id] === 'number');
  if (numberField) return `${category.name} ${entry.values[numberField.id]}${numberField.unit ?? ''}`;
  return category.name;
}

export function entrySubtitle(entry: Entry, category: Category): string {
  const title = entryTitle(entry, category);
  const parts: string[] = [];
  for (const field of category.fields) {
    const value = entry.values[field.id];
    if (value === undefined || value === '' || value === false || value === 0) continue;
    const text = formatField(field, value);
    if (!text || text === title) continue;
    parts.push(text);
  }
  return parts.join(' · ');
}

export function templateLabel(entry: Entry, category: Category): string {
  const title = entryTitle(entry, category);
  const place = entry.values.place;
  if (typeof place === 'string' && place && place !== title) return `${title} · ${place}`;
  const artist = entry.values.artist;
  if (typeof artist === 'string' && artist && artist !== title) return `${title} · ${artist}`;
  return title;
}

export function templateKey(entry: Entry, category: Category): string {
  const parts: string[] = [];
  for (const field of category.fields) {
    if (field.type === 'date' || field.quick || field.id === 'memo' || field.label === 'メモ') continue;
    const value = entry.values[field.id];
    if (value === undefined || value === '' || value === false) continue;
    parts.push(`${field.id}=${String(value)}`);
  }
  return parts.join('|') || entry.id;
}

export function haystack(entry: Entry, category: Category): string {
  const parts = [category.name];
  for (const field of category.fields) {
    const value = entry.values[field.id];
    if (value === undefined || value === false) continue;
    parts.push(field.label, String(value));
  }
  return fold(parts.join(' '));
}

export type RangeFilter = 'all' | 'week' | 'month';

export function entryYears(categories: Category[], entries: Entry[]): number[] {
  const years = new Set<number>([new Date().getFullYear()]);
  const byId = new Map(categories.map((category) => [category.id, category]));
  for (const entry of entries) {
    const category = byId.get(entry.categoryId);
    if (category) years.add(new Date(occurredAt(entry, category)).getFullYear());
  }
  return [...years].sort((a, b) => b - a);
}

export function entryMatches(
  entry: Entry,
  category: Category,
  query: string,
  selectFilters: Record<string, string>,
  range: RangeFilter,
  now = Date.now(),
): boolean {
  const trimmed = query.trim();
  if (trimmed && !haystack(entry, category).includes(fold(trimmed))) return false;
  for (const [fieldId, value] of Object.entries(selectFilters)) {
    const selected = entry.values[fieldId];
    if (value && !(Array.isArray(selected) ? selected.includes(value) : selected === value)) return false;
  }
  if (range !== 'all') {
    const when = occurredAt(entry, category);
    if (range === 'week') {
      const start = startOfWeek(now);
      if (when < start || when >= addDays(start, 7)) return false;
    }
    if (range === 'month') {
      const start = startOfMonth(now);
      const next = new Date(start);
      next.setMonth(next.getMonth() + 1);
      if (when < start || when >= next.getTime()) return false;
    }
  }
  return true;
}

/** Entries in any category whose text matches. An empty query matches nothing, so the tile grid stays up. */
export function matchingEntries(categories: Category[], entries: Entry[], query: string, now = Date.now()): Entry[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const byId = new Map(categories.map((category) => [category.id, category]));
  return sortedEntries(
    categories,
    entries.filter((entry) => {
      const category = byId.get(entry.categoryId);
      return category ? entryMatches(entry, category, trimmed, {}, 'all', now) : false;
    }),
  );
}

export function countsByDay(categories: Category[], entries: Entry[]): Map<string, number> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const category = byId.get(entry.categoryId);
    if (!category) continue;
    const key = dayKey(occurredAt(entry, category));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function heatLevel(count: number): 0 | 1 | 2 | 3 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  return 3;
}

export interface WeekBucket {
  start: number;
  label: string;
  count: number;
}

export interface Stats {
  weekCount: number;
  monthCount: number;
  weeks: WeekBucket[];
  byCategory: { category: Category; count: number; extra: string }[];
  topDrinks: { label: string; count: number; sum: number }[];
  topSongs: { label: string; count: number }[];
  wantCount: number;
  karaokeId?: string;
}

export function computeStats(categories: Category[], entries: Entry[], now = Date.now()): Stats {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const whenOf = (entry: Entry) => {
    const category = byId.get(entry.categoryId);
    return category ? occurredAt(entry, category) : entry.createdAt;
  };
  const weekStart = startOfWeek(now);
  const monthStart = startOfMonth(now);
  let weekCount = 0;
  let monthCount = 0;
  for (const entry of entries) {
    const when = whenOf(entry);
    if (when >= weekStart && when < addDays(weekStart, 7)) weekCount += 1;
    if (when >= monthStart) monthCount += 1;
  }
  const weeks: WeekBucket[] = [];
  for (let i = 7; i >= 0; i--) {
    const start = addDays(weekStart, -7 * i);
    const end = addDays(start, 7);
    const count = entries.filter((entry) => {
      const when = whenOf(entry);
      return when >= start && when < end;
    }).length;
    const date = new Date(start);
    weeks.push({ start, label: `${date.getMonth() + 1}/${date.getDate()}`, count });
  }
  const byCategory = categories.map((category) => {
    const own = entries.filter((entry) => entry.categoryId === category.id);
    const quick = category.fields.find((field) => field.type === 'number' && (field.quick || field.unit));
    let extra = '';
    if (quick) {
      const sum = own.reduce((total, entry) => total + (typeof entry.values[quick.id] === 'number' ? (entry.values[quick.id] as number) : 0), 0);
      if (sum) extra = `合計 ${sum}${quick.unit ?? ''}`;
    }
    return { category, count: own.length, extra };
  });
  const alcohol = categories.find((category) => category.builtin === 'alcohol');
  const topDrinks: Stats['topDrinks'] = [];
  if (alcohol) {
    const grouped = new Map<string, { count: number; sum: number }>();
    for (const entry of entries) {
      if (entry.categoryId !== alcohol.id) continue;
      const name = typeof entry.values.name === 'string' ? entry.values.name.trim() : '';
      if (!name) continue;
      const row = grouped.get(name) ?? { count: 0, sum: 0 };
      row.count += 1;
      row.sum += typeof entry.values.amount === 'number' ? entry.values.amount : 1;
      grouped.set(name, row);
    }
    for (const [label, row] of grouped) topDrinks.push({ label, ...row });
    topDrinks.sort((a, b) => b.sum - a.sum || b.count - a.count);
  }
  const karaoke = categories.find((category) => category.builtin === 'karaoke');
  const topSongs: Stats['topSongs'] = [];
  let wantCount = 0;
  if (karaoke) {
    const grouped = new Map<string, number>();
    for (const entry of entries) {
      if (entry.categoryId !== karaoke.id) continue;
      if (entry.values.status === '歌いたい') wantCount += 1;
      if (entry.values.status !== '歌った') continue;
      const song = typeof entry.values.song === 'string' ? entry.values.song.trim() : '';
      if (!song) continue;
      const artist = typeof entry.values.artist === 'string' ? entry.values.artist.trim() : '';
      const label = artist ? `${song} / ${artist}` : song;
      grouped.set(label, (grouped.get(label) ?? 0) + 1);
    }
    for (const [label, count] of grouped) topSongs.push({ label, count });
    topSongs.sort((a, b) => b.count - a.count);
  }
  return {
    weekCount,
    monthCount,
    weeks,
    byCategory: byCategory.filter((row) => row.count > 0),
    topDrinks: topDrinks.slice(0, 5),
    topSongs: topSongs.slice(0, 5),
    wantCount,
    karaokeId: karaoke?.id,
  };
}

export interface DayGroup {
  key: string;
  ts: number;
  entries: Entry[];
}

export function groupByDay(categories: Category[], entries: Entry[]): DayGroup[] {
  const ordered = sortedEntries(categories, entries);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const groups: DayGroup[] = [];
  for (const entry of ordered) {
    const category = byId.get(entry.categoryId);
    const when = category ? occurredAt(entry, category) : entry.createdAt;
    const key = dayKey(when);
    const last = groups[groups.length - 1];
    if (!last || last.key !== key) groups.push({ key, ts: when, entries: [entry] });
    else last.entries.push(entry);
  }
  return groups;
}

export function sortedEntries(categories: Category[], entries: Entry[]): Entry[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return [...entries].sort((a, b) => {
    const categoryA = byId.get(a.categoryId);
    const categoryB = byId.get(b.categoryId);
    const timeA = categoryA ? occurredAt(a, categoryA) : a.createdAt;
    const timeB = categoryB ? occurredAt(b, categoryB) : b.createdAt;
    return timeB - timeA;
  });
}

export function splitOptions(raw: string): string[] {
  const seen = new Set<string>();
  const options: string[] = [];
  for (const part of raw.split(/[、,，]/)) {
    const trimmed = part.trim().slice(0, 40);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    options.push(trimmed);
    if (options.length >= 24) break;
  }
  return options;
}

export function selectChoices(field: FieldDef, entries: Entry[]): string[] {
  const options = [...(field.options ?? [])];
  const seen = new Set(options);
  for (const entry of entries) {
    const value = entry.values[field.id];
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item === 'string' && item && !seen.has(item)) {
        seen.add(item);
        options.push(item);
      }
    }
  }
  return options;
}
