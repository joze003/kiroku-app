export interface StampSource {
  icon: string;
  name: string;
  stamp?: string;
  color?: string;
  builtin?: string;
  secret?: boolean;
}

/** Known emoji rendered as a one-character seal. Stored icons are not rewritten. */
const EMOJI_STAMP: Record<string, string> = {
  '🍺': '酒',
  '🍻': '酒',
  '🍷': '酒',
  '🍸': '酒',
  '🍹': '酒',
  '🥃': '酒',
  '🥂': '酒',
  '🍶': '酒',
  '🎤': '歌',
  '🎵': '歌',
  '🎶': '歌',
  '🎧': '歌',
  '🎹': '歌',
  '🎸': '歌',
  '📅': '催',
  '🎉': '催',
  '🎊': '催',
  '🎈': '催',
  '🌙': '夜',
  '🌃': '夜',
  '🌸': '花',
  '☕': '茶',
  '🍵': '茶',
  '🍰': '菓',
  '🍜': '麺',
  '📚': '読',
  '✈️': '旅',
  '✈': '旅',
  '🎮': '遊',
  '🏃': '走',
  '💤': '眠',
  '⭐': '星',
  '📝': '記',
  '🐾': '獣',
  '💼': '務',
  '🎁': '贈',
  '📷': '撮',
  '🗂': '類',
  '🤝': '共',
  '📦': '控',
  '📲': '置',
  '🔒': '錠',
  '🎨': '美',
  '🎬': '映',
  '🍳': '食',
  '🚶': '歩',
  '🧳': '旅',
  '🛍️': '買',
  '🧹': '掃',
  '📖': '読',
  '✏️': '学',
  '💻': '務',
  '🩺': '健',
  '💄': '美',
  '🧸': '子',
  '🌱': '草',
  '🎣': '魚',
  '🚗': '車',
  '🛠️': '趣',
  '🎲': '楽',
  '🌍': '世',
  '⏰': '時',
};

const BUILTIN_STAMP: Record<string, string> = {
  alcohol: '酒',
  karaoke: '歌',
  event: '催',
  night: '夜',
  dayone: '日',
};

function singleSeal(icon: string): string | null {
  const chars = [...icon.normalize('NFC')].filter((ch) => ch.trim());
  if (chars.length !== 1) return null;
  return /[\u3040-\u30ff\u4e00-\u9fff々〆]/.test(chars[0]) ? chars[0] : null;
}

export function stampFor(category: StampSource, forceSeal = false): string {
  if (forceSeal && category.stamp) return category.stamp;
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (!forceSeal && root && root.dataset.display !== 'eva' && root.dataset.theme === 'icons') return category.icon.trim() || '📝';
  if (category.stamp) return category.stamp;
  const icon = category.icon.trim();
  if (EMOJI_STAMP[icon]) return EMOJI_STAMP[icon];
  const seal = singleSeal(icon);
  if (seal) return seal;
  if (category.builtin && BUILTIN_STAMP[category.builtin]) return BUILTIN_STAMP[category.builtin];
  const name = [...category.name.trim()].find((ch) => /\S/.test(ch));
  return name || '記';
}

export function stampStyle(category: StampSource): string {
  return category.color && /^#[0-9a-fA-F]{6}$/.test(category.color) ? ` style="color:${category.color}"` : '';
}

export function stampTone(category: StampSource): 'shu' | 'ai' | 'custom' {
  if (category.color) return 'custom';
  if (category.builtin === 'alcohol' || EMOJI_STAMP[category.icon.trim()] === '酒' || stampFor(category) === '酒') return 'shu';
  return 'ai';
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const MONTHS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const KANJI = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function kanjiYear(n: number): string {
  if (n <= 1) return '元';
  if (n < 10) return KANJI[n] ?? String(n);
  if (n === 10) return '十';
  if (n < 20) return `十${KANJI[n % 10] ?? ''}`;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${KANJI[tens] ?? ''}十${ones ? (KANJI[ones] ?? '') : ''}`;
}

export function weekdayKanji(date: Date): string {
  return WEEK[date.getDay()] ?? '';
}

export function monthKanji(date: Date): string {
  return `${MONTHS[date.getMonth() + 1] ?? ''}月`;
}

/** 令和八年 十二月 — display only. */
export function warekiHeading(date: Date): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const reiwa = year > 2019 || (year === 2019 && month >= 5);
  const era = reiwa ? '令和' : '平成';
  const eraYear = reiwa ? year - 2018 : year - 1988;
  return `${era}${kanjiYear(eraYear)}年 ${monthKanji(date)}`;
}
