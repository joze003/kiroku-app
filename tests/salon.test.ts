import { describe, expect, it } from 'vitest';
import { esc } from '../src/html';
import { parseHash } from '../src/router';
import {
  SALON_COUPON_PATH,
  SALON_PATH,
  SALON_TITLE,
  STYLIST_NAME,
  YONEKI_SALONS,
  couponPickerHtml,
  SALON_WEEK_MAX,
  formatAsOf,
  salonListHtml,
  salonWeekIndex,
  salonWeekRangeLabel,
  tokyoTodayISO,
} from '../src/salons';

describe('米城さんの空き', () => {
  it('is a settings entry that opens an in-app screen', () => {
    expect(YONEKI_SALONS.map((salon) => [salon.id, salon.storeId, salon.stylistId, salon.defaults.mens.couponId, salon.defaults.womens.couponId])).toEqual([
      ['annan', 'H000397208', 'T000452019', 'CP00000006381472', 'CP00000006381339'],
      ['toap', 'H000594252', 'T000785325', 'CP00000008534309', 'CP00000008554378'],
      ['ruset', 'H000780457', 'T001058744', 'CP00000010575456', 'CP00000010575432'],
    ]);
    expect(parseHash('#/salon')).toEqual({ name: 'salon' });
    expect(parseHash(`#${SALON_COUPON_PATH}`)).toEqual({ name: 'salon-coupons' });
  });

  it('puts the primary controls on the left and keeps 予約 first', () => {
    const html = salonListHtml();
    expect(html).toContain(STYLIST_NAME);
    expect(html).toContain('3つのお店の空きを、クーポンを選んで確認できます。');
    expect(html).not.toContain('eva-kicker');
    expect(html.indexOf('salon-cut-mens')).toBeLessThan(html.indexOf('salon-cut-womens'));
    expect(html.indexOf('salon-refresh')).toBeLessThan(html.indexOf('salon-coupons'));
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

  it('shows open times, an empty week, and a missing coupon', () => {
    const html = salonListHtml(YONEKI_SALONS, false, {
      cut: 'womens',
      asOf: '12/17(木) 0:10 時点\u3000今週',
      cards: {
        annan: { status: 'ready', days: [{ label: '12/19(土)', times: ['21:00'] }] },
        toap: { status: 'ready', days: [] },
        ruset: { status: 'ready', missing: true, days: [] },
      },
    });
    expect(html).toContain('aria-pressed="true">女性カット');
    expect(html).toContain('12/19(土)');
    expect(html).toContain('>21:00<');
    expect(html).toContain('この1週間は空きなし');
    expect(html).toContain('クーポンが見つからないよ。選び直してね');
    expect(html).toContain('data-testid="salon-repick-ruset"');
    const annan = html.slice(html.indexOf('data-testid="salon-annan"'), html.indexOf('data-testid="salon-toap"'));
    expect(annan.indexOf('salon-reserve-annan')).toBeGreaterThan(annan.indexOf('>21:00<'));
  });

  it('adds the eva kicker without moving 予約 off the left', () => {
    const html = salonListHtml(YONEKI_SALONS, true);
    expect(html).toContain('HOT PEPPER // 空き状況');
    const annan = html.slice(html.indexOf('data-testid="salon-annan"'));
    expect(annan.indexOf('salon-reserve-annan')).toBeLessThan(annan.indexOf('salon-page-annan'));
  });

  it('puts 保存 on the left of the coupon picker', () => {
    const html = couponPickerHtml(YONEKI_SALONS, 'mens', {
      annan: {
        status: 'ready',
        selectedId: 'CP00000006381472',
        coupons: [{ couponId: 'CP00000006381472', name: '★男性予約用★メンズカット ￥4000' }],
      },
    });
    expect(html).toContain('どのボタンで使うクーポンを変える？');
    expect(html.indexOf('salon-cut-mens')).toBeLessThan(html.indexOf('salon-cut-womens'));
    expect(html.indexOf('salon-coupon-save')).toBeLessThan(html.indexOf('salon-coupon-reset'));
    expect(html).toContain('この内容で保存');
    expect(html).toContain('最初にもどす');
    expect(html).toContain('checked');
    expect(SALON_PATH).toBe('/salon');
    expect(SALON_TITLE).toBe('米城さんの空き');
  });

  it('formats the fetched time in Tokyo', () => {
    expect(formatAsOf(Date.parse('2026-12-16T15:10:00Z'))).toBe('12/17(木) 0:10 時点\u3000今週');
    expect(formatAsOf(Date.parse('2026-12-16T15:10:00Z'), '12/25（金）–12/31（木）')).toBe('12/17(木) 0:10 時点\u300012/25（金）–12/31（木）');
  });

  it('picks the 7-day window that contains the chosen day', () => {
    const today = '2026-12-17';
    expect(tokyoTodayISO(Date.parse('2026-12-16T15:10:00Z'))).toBe(today);
    expect(salonWeekIndex(today, today)).toBe(0);
    expect(salonWeekIndex('2026-12-23', today)).toBe(0);
    expect(salonWeekIndex('2026-12-24', today)).toBe(1);
    expect(salonWeekIndex('2026-12-16', today)).toBeNull();
    expect(salonWeekIndex('2027-02-11', today)).toBe(SALON_WEEK_MAX);
    expect(salonWeekIndex('2027-02-18', today)).toBeNull();
    expect(salonWeekRangeLabel(1, '2026-12-18')).toBe('12/25（金）–12/31（木）');

    const html = salonListHtml(YONEKI_SALONS, false, {
      week: { today: '2026-12-18', index: 1, year: 2026, month: 11 },
    });
    expect(html).toContain('data-testid="salon-week"');
    expect(html).toContain('data-testid="salon-week-label"');
    expect(html).toContain('12/25（金）–12/31（木）');
    expect(html.indexOf('data-salon-month="-1"')).toBeLessThan(html.indexOf('data-salon-month="1"'));
    const tag = (day: string) => {
      const at = html.indexOf(`data-salon-day="${day}"`);
      return html.slice(html.lastIndexOf('<button', at), html.indexOf('>', at) + 1);
    };
    const past = tag('2026-12-17');
    const chosen = tag('2026-12-25');
    expect(past).toContain('disabled');
    expect(chosen).toContain('is-week');
    expect(chosen).not.toContain('disabled');
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|hotpepper\.jp\/api/i);
  });
});
