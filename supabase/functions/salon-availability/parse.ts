/** Smartphone Hot Pepper reservation HTML. The grid is 9:00–21:30 in 30-minute steps. */

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const MONTH: Record<string, number> = {
  Jan: 1,
  Feb: 2,
  Mar: 3,
  Apr: 4,
  May: 5,
  Jun: 6,
  Jul: 7,
  Aug: 8,
  Sep: 9,
  Oct: 10,
  Nov: 11,
  Dec: 12,
};

export type OpenDay = { label: string; times: string[] };

export type ParsedAvailability = {
  missing: boolean;
  couponName: string;
  stylistName: string;
  days: OpenDay[];
};

export type ParsedCoupon = { couponId: string; name: string };

export function decodeHtml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number(num)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function compact(value: string): string {
  return value.replace(/\s+/g, '');
}

/** The schedule page may append a price. A longer sibling name (…カット+シャンプー) does not match. */
export function couponNamesMatch(selected: string, expected: string): boolean {
  const left = selected.replace(/\s+/g, ' ').trim();
  const right = expected.replace(/\s+/g, ' ').trim();
  if (!right) return left.length > 0;
  if (!left) return false;
  if (left === right) return true;
  const short = left.length < right.length ? left : right;
  const long = left.length < right.length ? right : left;
  if (short.length < 4 || !long.startsWith(short)) return false;
  const rest = long.slice(short.length).trimStart();
  return rest.startsWith('￥') || rest.startsWith('¥');
}

export function slotLabel(index: number): string {
  const minutes = 9 * 60 + index * 30;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${hour}:${String(minute).padStart(2, '0')}`;
}

function sliceBalanced(html: string, tag: string): string {
  const re = new RegExp(`</?${tag}\\b[^>]*>`, 'gi');
  let depth = 1;
  for (const match of html.matchAll(re)) {
    const token = match[0];
    if (token.startsWith('</')) depth -= 1;
    else depth += 1;
    if (depth === 0) return html.slice(0, match.index ?? 0);
  }
  return html;
}

function w12pCells(html: string): string[] {
  const cells: string[] = [];
  const re = /<td\b[^>]*\bclass="[^"]*\bw12p\b[^"]*"[^>]*>/gi;
  for (const match of html.matchAll(re)) {
    const start = (match.index ?? 0) + match[0].length;
    cells.push(sliceBalanced(html.slice(start), 'td'));
  }
  return cells;
}

function labelFromCalDate(raw: string, weekdayHint: string): string | null {
  const match = raw.trim().match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+\d{2}:\d{2}:\d{2}\s+\S+\s+(\d{4})$/);
  if (!match) return null;
  const month = MONTH[match[1]];
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!month || day < 1 || day > 31 || year < 2000) return null;
  const hinted = weekdayHint.replace(/[()]/g, '').trim();
  const weekday = WEEK.includes(hinted) ? hinted : WEEK[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}/${day}(${weekday})`;
}

function parseDateCell(inner: string): string | null {
  const match = inner.match(/<span\b[^>]*\bclass="[^"]*\bcalDate\b[^"]*"[^>]*>([^<]*)<\/span>\s*\(([^)]*)\)/i);
  if (!match) return null;
  return labelFromCalDate(decodeHtml(match[1]), decodeHtml(match[2]));
}

function classList(tag: string): string[] {
  const match = tag.match(/\bclass="([^"]*)"/i);
  return match?.[1].split(/\s+/).filter(Boolean) ?? [];
}

function extractTimeTable(html: string): string | null {
  const re = /<table\b[^>]*>/gi;
  for (const match of html.matchAll(re)) {
    if (!classList(match[0]).includes('timeTable')) continue;
    const start = (match.index ?? 0) + match[0].length;
    return sliceBalanced(html.slice(start), 'table');
  }
  return null;
}

function isOpenSlot(cellHtml: string): boolean {
  const text = decodeHtml(cellHtml).replace(/<[^>]+>/g, '');
  return text.includes('◎');
}

function openTimes(columnHtml: string): string[] {
  const table = extractTimeTable(columnHtml);
  if (!table) return [];
  const times: string[] = [];
  let index = 0;
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    if (isOpenSlot(row[1])) times.push(slotLabel(index));
    index += 1;
  }
  return times;
}

function readDays(html: string): OpenDay[] | null {
  const dates: string[] = [];
  const columns: string[] = [];
  for (const cell of w12pCells(html)) {
    const label = parseDateCell(cell);
    if (label) {
      dates.push(label);
      continue;
    }
    if (cell.includes('closeColText') || extractTimeTable(cell)) columns.push(cell);
  }
  if (dates.length === 0 || dates.length !== columns.length) return null;
  return dates.map((label, index) => ({ label, times: openTimes(columns[index] ?? '') }));
}

function innerText(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  if (!match?.[1]) return '';
  return decodeHtml(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function parseAvailabilityPage(
  html: string,
  expected: { stylistName: string; couponName?: string },
): ParsedAvailability {
  const title = innerText(html, /<title>([\s\S]*?)<\/title>/i);
  const couponName = innerText(html, /<p\b[^>]*\bclass="[^"]*\brsvSelectedItemName\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const stylistName = innerText(html, /<p\b[^>]*\bclass="[^"]*\bselectedStylistName\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const schedule = title.includes('来店日時・指名選択');
  const stylistOk = compact(stylistName) === compact(expected.stylistName);
  const couponOk = couponNamesMatch(couponName, expected.couponName ?? '');
  const parsed = schedule ? readDays(html) : null;
  if (!schedule || !stylistOk || !couponOk || !parsed) {
    return { missing: true, couponName, stylistName, days: [] };
  }
  return {
    missing: false,
    couponName,
    stylistName,
    days: parsed.filter((day) => day.times.length > 0),
  };
}

export function parseCoupons(html: string): ParsedCoupon[] {
  const blocks = html.split(/<li\b[^>]*\bclass="[^"]*\bcouponMenuCassette\b[^"]*"[^>]*>/i).slice(1);
  const coupons: ParsedCoupon[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    const idMatch = block.match(/couponId=(CP\d{6,20})/i);
    const nameMatch = block.match(/<h3\b[^>]*\bclass="[^"]*\bcouponMenuName\b[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    if (!idMatch?.[1] || !nameMatch?.[1] || seen.has(idMatch[1])) continue;
    const name = decodeHtml(nameMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!name) continue;
    seen.add(idMatch[1]);
    coupons.push({ couponId: idMatch[1], name });
    if (coupons.length >= 80) break;
  }
  return coupons;
}
