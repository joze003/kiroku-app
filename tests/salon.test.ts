import { describe, expect, it } from 'vitest';
import { esc } from '../src/html';
import { parseHash } from '../src/router';
import { SALON_PATH, SALON_TITLE, STYLIST_NAME, YONEKI_SALONS, salonListHtml } from '../src/salons';
import { MENU_LINKS } from '../src/views/menu';

describe('米城さんの空き', () => {
  it('is a settings entry that opens an in-app screen', () => {
    expect(MENU_LINKS[0]).toEqual([SALON_PATH, '髪', SALON_TITLE]);
    expect(parseHash('#/salon')).toEqual({ name: 'salon' });
  });

  it('lists the three shops as links only, with 予約 on the left', () => {
    const html = salonListHtml();
    expect(html).toContain(STYLIST_NAME);
    expect(html).toContain('3つのお店。空きはホットペッパーで見てね。');
    expect(html).not.toContain('eva-kicker');
    expect(html.match(/<article/g)).toHaveLength(3);

    for (const salon of YONEKI_SALONS) {
      const card = html.slice(html.indexOf(`data-testid="salon-${salon.id}"`));
      const reserveAt = card.indexOf(`data-testid="salon-reserve-${salon.id}"`);
      const pageAt = card.indexOf(`data-testid="salon-page-${salon.id}"`);
      expect(reserveAt).toBeGreaterThan(-1);
      expect(pageAt).toBeGreaterThan(reserveAt);
      expect(card).toContain(`href="${esc(salon.reserveUrl)}"`);
      expect(card).toContain(`href="${esc(salon.stylistUrl)}"`);
      expect(card).toContain(`>${salon.name}<`);
      expect(card).toContain(`>${salon.reading}<`);
    }

    expect(html.match(/target="_blank"/g)).toHaveLength(6);
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(6);
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|hotpepper\.jp\/api/i);
  });

  it('adds the eva kicker without moving 予約 off the left', () => {
    const html = salonListHtml(YONEKI_SALONS, true);
    expect(html).toContain('HOT PEPPER // 外部のページ');
    const annan = html.slice(html.indexOf('data-testid="salon-annan"'));
    expect(annan.indexOf('salon-reserve-annan')).toBeLessThan(annan.indexOf('salon-page-annan'));
  });
});
