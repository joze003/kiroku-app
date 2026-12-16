import { esc } from './html';
import { stampFor, stampStyle, stampTone } from './present';
import type { Category } from './types';

export type BoardMode = 'write' | 'view';

export function categoryHref(mode: BoardMode, id: string): string {
  return mode === 'write' ? `/c/${id}/new` : `/c/${id}`;
}

function tile(mode: BoardMode, spec: { testId: string; href: string; back: string; seal: string; tone: string; name: string; label: string; color?: string; code?: string }): string {
  const mark = mode === 'write' ? '<span class="tile-mark" aria-hidden="true">+</span>' : '';
  const code = spec.code ? `<span class="tile-code">${esc(spec.code)}</span>` : '';
  const sealStyle = stampStyle({ icon: '', name: '', color: spec.color });
  return `<button type="button" class="tile${mode === 'write' ? ' tile-write' : ''}" data-testid="${esc(spec.testId)}" data-board="${esc(spec.href)}" data-return="${esc(spec.back)}" aria-label="${esc(spec.label)}">${mark}${code}<span class="seal ${spec.tone}"${sealStyle}>${esc(spec.seal)}</span><span class="tile-name">${esc(spec.name)}</span></button>`;
}

/** Same category order on both tabs. View tiles carry no counts. Eva adds unit codes and a panel title. */
export function boardHtml(mode: BoardMode, categories: Category[], options?: { eva?: boolean }): string {
  const eva = options?.eva === true;
  const back = mode === 'write' ? '/' : '/view';
  const tiles = categories.map((category, index) => {
    const name = category.name;
    return tile(mode, {
      testId: `tile-${mode}-${category.id}`,
      href: categoryHref(mode, category.id),
      back,
      seal: stampFor(category),
      tone: stampTone(category),
      color: category.color,
      name,
      label: mode === 'write' ? `${name}を記す` : `${name}を見る`,
      code: eva ? `C-${String(index + 1).padStart(2, '0')}` : undefined,
    });
  });
  const empty = categories.length ? '' : '<p class="hint">カテゴリがまだないよ</p>';
  const grid = `<div class="tiles">${tiles.join('')}</div>`;
  if (!eva) return `${empty}${grid}`;
  return `${empty}<section class="eva-cat"><div class="eva-hazard" aria-hidden="true"></div><div class="eva-cat-head"><span class="eva-kicker">CATEGORY SELECT // カテゴリ</span><span class="eva-kicker">SELECT TO RECORD</span></div>${grid}</section>`;
}
