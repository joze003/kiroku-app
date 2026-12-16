import { esc } from './html';

/** One Hot Pepper Beauty shop for 米城 雄太. Edit this list when a shop changes. */
export type CutId = 'mens' | 'womens';

export type CouponChoice = {
  couponId: string;
  /** Menu name when we know it. Empty means the relay checks the page without a name. */
  name: string;
};

export type Salon = {
  id: string;
  name: string;
  reading: string;
  storeId: string;
  stylistId: string;
  stylistUrl: string;
  reserveUrl: string;
  defaults: Record<CutId, CouponChoice>;
};

export const STYLIST_NAME = '米城 雄太';
export const SALON_PATH = '/salon';
export const SALON_COUPON_PATH = '/salon/coupons';
export const SALON_TITLE = '米城さんの空き';
export const SALON_COUPON_TITLE = 'クーポンを変える';

const CUTS: { id: CutId; label: string }[] = [
  { id: 'mens', label: 'メンズカット' },
  { id: 'womens', label: '女性カット' },
];

function shop(input: {
  id: string;
  name: string;
  reading: string;
  storeId: string;
  stylistId: string;
  defaults: Record<CutId, CouponChoice>;
}): Salon {
  return {
    ...input,
    stylistUrl: `https://beauty.hotpepper.jp/sln${input.storeId}/stylist/${input.stylistId}/`,
    reserveUrl: `https://beauty.hotpepper.jp/CSP/bt/reserve/?storeId=${input.storeId}&stylistId=${input.stylistId}`,
  };
}

export const YONEKI_SALONS: Salon[] = [
  shop({
    id: 'annan',
    name: 'アナン',
    reading: 'ANNAN',
    storeId: 'H000397208',
    stylistId: 'T000452019',
    defaults: {
      mens: { couponId: 'CP00000006381472', name: '' },
      womens: { couponId: 'CP00000006381339', name: '☆女性予約用☆小顔似合わせカット' },
    },
  }),
  shop({
    id: 'toap',
    name: 'トープ',
    reading: 'toap.',
    storeId: 'H000594252',
    stylistId: 'T000785325',
    defaults: {
      mens: { couponId: 'CP00000008534309', name: '' },
      womens: { couponId: 'CP00000008554378', name: '女性予約専用♪似合わせカット' },
    },
  }),
  shop({
    id: 'ruset',
    name: 'ルセット',
    reading: 'Ruset',
    storeId: 'H000780457',
    stylistId: 'T001058744',
    defaults: {
      mens: { couponId: 'CP00000010575456', name: '' },
      womens: { couponId: 'CP00000010575432', name: '☆女性予約用☆小顔似合わせカット' },
    },
  }),
];

export type OpenDay = { label: string; times: string[] };

export type SalonCardState = {
  status: 'loading' | 'ready' | 'error' | 'config';
  missing?: boolean;
  days?: OpenDay[];
};

export type SalonListState = {
  cut?: CutId;
  asOf?: string;
  unconfigured?: boolean;
  cards?: Record<string, SalonCardState>;
};

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const WEEK_EN: Record<string, string> = { Sun: '日', Mon: '月', Tue: '火', Wed: '水', Thu: '木', Fri: '金', Sat: '土' };

/** `12/17(木) 0:10 時点　今週` in Asia/Tokyo. */
export function formatAsOf(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(new Date(epochMs));
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  let hour = pick('hour');
  if (hour === '24') hour = '0';
  const minute = pick('minute').padStart(2, '0');
  const weekday = WEEK_EN[pick('weekday')] ?? WEEK[new Date(epochMs).getDay()] ?? '';
  return `${Number(pick('month'))}/${Number(pick('day'))}(${weekday}) ${Number(hour)}:${minute} 時点\u3000今週`;
}

function externalLink(href: string, label: string, aria: string, testId: string, ghost = false): string {
  const cls = ghost ? 'btn ghost' : 'btn';
  return `<a class="${cls}" data-testid="${esc(testId)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(aria)}">${esc(label)}</a>`;
}

function cutToggle(cut: CutId, label: string): string {
  const buttons = CUTS.map(
    (item) =>
      `<button type="button" data-cut="${item.id}" data-testid="salon-cut-${item.id}" aria-pressed="${cut === item.id ? 'true' : 'false'}">${item.label}</button>`,
  ).join('');
  return `<div class="tog salon-cut" role="group" aria-label="${esc(label)}">${buttons}</div>`;
}

function dayHtml(day: OpenDay): string {
  const chips = day.times.map((time) => `<span class="slot">${esc(time)}</span>`).join('');
  return `<div class="salon-day"><span class="salon-date">${esc(day.label)}</span><span class="salon-slots">${chips}</span></div>`;
}

function cardBody(salon: Salon, card: SalonCardState | undefined, unconfigured: boolean): string {
  if (unconfigured) return '';
  const status = card?.status ?? 'loading';
  if (status === 'config') return '';
  if (status === 'loading') return '<p class="hint" data-testid="salon-loading">空きを見ているよ</p>';
  if (status === 'error') return '<p class="salon-missing">空きを取れなかった。更新してみてね</p>';
  if (card?.missing) {
    return `<p class="salon-missing">クーポンが見つからないよ。選び直してね</p>
      <button type="button" class="btn tiny ghost salon-repick" data-testid="salon-repick-${esc(salon.id)}" data-salon-repick>選び直す</button>`;
  }
  const days = card?.days ?? [];
  if (days.length === 0) return '<p class="salon-none">この1週間は空きなし</p>';
  return `<div class="salon-days">${days.map(dayHtml).join('')}</div>`;
}

/** Availability for the three shops. Reserve stays on the left. */
export function salonListHtml(salons: readonly Salon[] = YONEKI_SALONS, eva = false, state: SalonListState = {}): string {
  const cut = state.cut ?? 'mens';
  const cards = salons
    .map((salon) => {
      const reserve = externalLink(salon.reserveUrl, '予約する', `${salon.name}の予約ページを開く`, `salon-reserve-${salon.id}`);
      const page = externalLink(salon.stylistUrl, '担当ページ', `${salon.name}の担当ページを開く`, `salon-page-${salon.id}`, true);
      return `<article class="salon-card" data-testid="salon-${esc(salon.id)}">
      <h2>${esc(salon.name)}<small>${esc(salon.reading)}</small></h2>
      ${cardBody(salon, state.cards?.[salon.id], !!state.unconfigured)}
      <div class="salon-links">${reserve}${page}</div>
    </article>`;
    })
    .join('');
  const kicker = eva ? '<p class="eva-kicker">HOT PEPPER // 空き状況</p>' : '';
  const note = state.unconfigured
    ? '<p class="salon-missing" data-testid="salon-unconfigured">空きを見る準備がまだだよ。歯車の「ふたりで共有」にサーバーを入れてね。</p>'
    : '';
  return `<section class="salon-list" data-testid="salon-list">
    ${kicker}
    <p class="salon-who">${esc(STYLIST_NAME)}</p>
    <p class="hint">3つのお店の空きを、クーポンを選んで確認できます。</p>
    ${cutToggle(cut, 'クーポンの種類')}
    <div class="salon-tools">
      <div class="salon-tools-actions">
        <button type="button" class="btn tiny" data-testid="salon-refresh">更新</button>
        <button type="button" class="btn tiny ghost" data-testid="salon-coupons">クーポンを変える</button>
      </div>
      <p class="salon-asof" data-testid="salon-asof">${esc(state.asOf ?? '')}</p>
    </div>
    ${note}
    ${cards}
  </section>`;
}

export type PickerCoupon = { couponId: string; name: string };

export type PickerSalonState = {
  status: 'loading' | 'ready' | 'error';
  coupons: PickerCoupon[];
  selectedId: string;
};

function couponOptions(salon: Salon, row: PickerSalonState | undefined): string {
  const status = row?.status ?? 'loading';
  if (status === 'loading') return '<p class="hint">クーポンを見ているよ</p>';
  if (status === 'error') return '<p class="salon-missing">クーポン一覧を取れなかった。もう一回開いてね</p>';
  const coupons = row?.coupons ?? [];
  if (coupons.length === 0) return '<p class="salon-none">クーポンが一覧にないよ</p>';
  const selected = row?.selectedId ?? '';
  const missing = selected && !coupons.some((coupon) => coupon.couponId === selected);
  const note = missing ? '<p class="salon-missing">今のクーポンが一覧にないよ</p>' : '';
  const options = coupons
    .map((coupon) => {
      const checked = coupon.couponId === selected ? ' checked' : '';
      return `<label class="coupon-option"><input type="radio" name="coupon-${esc(salon.id)}" value="${esc(coupon.couponId)}" data-coupon-name="${esc(coupon.name)}"${checked}><span>${esc(coupon.name)}</span></label>`;
    })
    .join('');
  return `${note}${options}`;
}

/** Which cut's coupon to edit, then one choice per salon. Save stays on the left. */
export function couponPickerHtml(
  salons: readonly Salon[] = YONEKI_SALONS,
  cut: CutId = 'mens',
  rows: Record<string, PickerSalonState> = {},
  unconfigured = false,
): string {
  const cards = salons
    .map(
      (salon) => `<article class="salon-card" data-testid="salon-coupon-${esc(salon.id)}">
      <h2>${esc(salon.name)}<small>${esc(salon.reading)}</small></h2>
      ${couponOptions(salon, rows[salon.id])}
    </article>`,
    )
    .join('');
  const note = unconfigured
    ? '<p class="salon-missing" data-testid="salon-unconfigured">空きを見る準備がまだだよ。歯車の「ふたりで共有」にサーバーを入れてね。</p>'
    : '';
  return `<section class="salon-list" data-testid="salon-coupons">
    <p class="hint">どのボタンで使うクーポンを変える？</p>
    ${cutToggle(cut, '変えるクーポン')}
    ${note}
    ${unconfigured ? '' : cards}
    <div class="salon-savebar">
      <button type="button" class="btn" data-testid="salon-coupon-save">この内容で保存</button>
      <button type="button" class="btn ghost" data-testid="salon-coupon-reset">最初にもどす</button>
    </div>
  </section>`;
}
