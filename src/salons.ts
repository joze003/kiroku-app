import { esc } from './html';

/** One Hot Pepper Beauty shop for 米城 雄太. Edit this list when a shop changes. */
export type Salon = {
  id: string;
  name: string;
  reading: string;
  stylistUrl: string;
  reserveUrl: string;
};

export const STYLIST_NAME = '米城 雄太';
export const SALON_PATH = '/salon';
export const SALON_TITLE = '米城さんの空き';

export const YONEKI_SALONS: Salon[] = [
  {
    id: 'annan',
    name: 'アナン',
    reading: 'ANNAN',
    stylistUrl: 'https://beauty.hotpepper.jp/slnH000397208/stylist/T000452019/',
    reserveUrl: 'https://beauty.hotpepper.jp/CSP/bt/reserve/?storeId=H000397208&stylistId=T000452019',
  },
  {
    id: 'toap',
    name: 'トープ',
    reading: 'toap.',
    stylistUrl: 'https://beauty.hotpepper.jp/slnH000594252/stylist/T000785325/',
    reserveUrl: 'https://beauty.hotpepper.jp/CSP/bt/reserve/?storeId=H000594252&stylistId=T000785325',
  },
  {
    id: 'ruset',
    name: 'ルセット',
    reading: 'Ruset',
    stylistUrl: 'https://beauty.hotpepper.jp/slnH000780457/stylist/T001058744/',
    reserveUrl: 'https://beauty.hotpepper.jp/CSP/bt/reserve/?storeId=H000780457&stylistId=T001058744',
  },
];

function externalLink(href: string, label: string, aria: string, testId: string, ghost = false): string {
  const cls = ghost ? 'btn ghost' : 'btn';
  return `<a class="${cls}" data-testid="${esc(testId)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(aria)}">${esc(label)}</a>`;
}

/** Static links only. The app does not request Hot Pepper. Reserve sits first so it stays on the left. */
export function salonListHtml(salons: readonly Salon[] = YONEKI_SALONS, eva = false): string {
  const cards = salons
    .map((salon) => {
      const reserve = externalLink(salon.reserveUrl, '予約する', `${salon.name}の予約ページを開く`, `salon-reserve-${salon.id}`);
      const page = externalLink(salon.stylistUrl, '担当ページ', `${salon.name}の担当ページを開く`, `salon-page-${salon.id}`, true);
      return `<article class="salon-card" data-testid="salon-${esc(salon.id)}">
      <h2>${esc(salon.name)}<small>${esc(salon.reading)}</small></h2>
      <div class="salon-links">${reserve}${page}</div>
    </article>`;
    })
    .join('');
  const kicker = eva ? '<p class="eva-kicker">HOT PEPPER // 外部のページ</p>' : '';
  return `<section class="salon-list" data-testid="salon-list">
    ${kicker}
    <p class="salon-who">${esc(STYLIST_NAME)}</p>
    <p class="hint">3つのお店。空きはホットペッパーで見てね。</p>
    ${cards}
  </section>`;
}
