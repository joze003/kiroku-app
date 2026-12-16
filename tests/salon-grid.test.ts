import { describe, expect, it } from 'vitest';
import { parseAvailabilityPage, parseCoupons } from '../supabase/functions/salon-availability/parse.ts';

function marks(openIndexes: number[]): string {
  return Array.from({ length: 26 }, (_, index) =>
    openIndexes.includes(index)
      ? '<tr><td class="wCircle"><a href="/reserve">&#9678;</a></td></tr>'
      : '<tr><td class="close"><span>×</span></td></tr>',
  ).join('');
}

function page(body: string): string {
  return `<title>来店日時・指名選択（アナン）｜ホットペッパービューティー</title>
    <p class="rsvSelectedItemName">★男性予約用★メンズカット ￥4000</p>
    <p class="selectedStylistName">米城 雄太</p>
    ${body}`;
}

describe('Hot Pepper grid parser', () => {
  it('keeps open start times and drops closed days', () => {
    const html = page(`
      <table summary="予約時間一覧">
        <td class="w12p"><span class="calDate">Sat Dec 19 00:00:00 JST 2026</span>(土)</td>
        <td class="w12p"><span class="calDate">Tue Dec 22 00:00:00 JST 2026</span>(火)</td>
      </table>
      <table id="jsiCalDayTable" summary="予約時間一覧">
        <td class="w12p"><table class="timeTable">${marks([0, 25])}</table></td>
        <td class="w12p close"><p class="closeColText">休業日</p></td>
      </table>`);
    const parsed = parseAvailabilityPage(html, { stylistName: '米城 雄太', couponName: '★男性予約用★メンズカット' });
    expect(parsed.missing).toBe(false);
    expect(parsed.couponName).toBe('★男性予約用★メンズカット ￥4000');
    expect(parsed.days).toEqual([{ label: '12/19(土)', times: ['9:00', '21:30'] }]);
  });

  it('treats an error page, the wrong stylist, or a different coupon as missing', () => {
    const menu = '<title>クーポン・メニュー選択（アナン）｜ホットペッパービューティー</title><p class="rsvSelectedItemName">別のクーポン</p>';
    expect(parseAvailabilityPage(menu, { stylistName: '米城 雄太' }).missing).toBe(true);

    const html = page(`
      <td class="w12p"><span class="calDate">Sat Dec 19 00:00:00 JST 2026</span>(土)</td>
      <td class="w12p"><table class="timeTable">${marks([0])}</table></td>`);
    expect(parseAvailabilityPage(html, { stylistName: '米城 雄太' }).missing).toBe(false);
    expect(parseAvailabilityPage(html.replace('米城 雄太', '高橋 真以子'), { stylistName: '米城 雄太' }).missing).toBe(true);
    expect(parseAvailabilityPage(html, { stylistName: '米城 雄太', couponName: '☆女性予約用☆小顔似合わせカット' }).missing).toBe(true);
    const priced = html.replace('★男性予約用★メンズカット ￥4000', '☆女性予約用☆小顔似合わせカット ￥4000');
    const shampoo = html.replace('★男性予約用★メンズカット ￥4000', '☆女性予約用☆小顔似合わせカット+シャンプー ￥4500');
    expect(parseAvailabilityPage(priced, { stylistName: '米城 雄太', couponName: '☆女性予約用☆小顔似合わせカット' }).missing).toBe(false);
    expect(parseAvailabilityPage(shampoo, { stylistName: '米城 雄太', couponName: '☆女性予約用☆小顔似合わせカット' }).missing).toBe(true);
  });

  it('reads coupon ids and names from the reserve page', () => {
    const html = `
      <li class="couponMenuCassette">
        <h3 class="couponMenuName">☆女性予約用☆小顔似合わせカット &amp; シャンプー</h3>
        <a href="/CSP/bt/reserve/afterCoupon?storeId=H000397208&amp;couponId=CP00000006381339&amp;add=0">このクーポンで予約</a>
      </li>
      <li class="couponMenuCassette">
        <h3 class="couponMenuName">★男性予約用★メンズカット ￥4000</h3>
        <a href="/afterCoupon?couponId=CP00000006381472&amp;add=1">メニューを追加</a>
        <a href="/afterCoupon?couponId=CP00000006381472&amp;add=0">このクーポンで予約</a>
      </li>`;
    expect(parseCoupons(html)).toEqual([
      { couponId: 'CP00000006381339', name: '☆女性予約用☆小顔似合わせカット & シャンプー' },
      { couponId: 'CP00000006381472', name: '★男性予約用★メンズカット ￥4000' },
    ]);
  });
});
