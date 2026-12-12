import { esc } from './html';
import { stampFor, stampStyle, stampTone } from './present';
import type { Category } from './types';

export type BoardMode = 'write' | 'view';

export function categoryHref(mode: BoardMode, id: string): string {
  return mode === 'write' ? `/c/${id}/new` : `/c/${id}`;
}

export function accountHref(mode: BoardMode): string {
  return mode === 'write' ? '/accounts/new' : '/accounts';
}

function tile(mode: BoardMode, spec: { testId: string; href: string; back: string; seal: string; tone: string; name: string; label: string; color?: string }): string {
  const mark = mode === 'write' ? '<span class="tile-mark" aria-hidden="true">+</span>' : '';
  const sealStyle = stampStyle({ icon: '', name: '', color: spec.color });
  return `<button type="button" class="tile${mode === 'write' ? ' tile-write' : ''}" data-testid="${esc(spec.testId)}" data-board="${esc(spec.href)}" data-return="${esc(spec.back)}" aria-label="${esc(spec.label)}">${mark}<span class="seal ${spec.tone}"${sealStyle}>${esc(spec.seal)}</span><span class="tile-name">${esc(spec.name)}</span></button>`;
}

/** Same order on both tabs: categories, then the account vault. View tiles carry no counts. */
export function boardHtml(mode: BoardMode, categories: Category[]): string {
  const back = mode === 'write' ? '/' : '/view';
  const tiles = categories.map((category) => {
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
    });
  });
  tiles.push(
    tile(mode, {
      testId: `tile-${mode}-account`,
      href: accountHref(mode),
      back,
      seal: '帳',
      tone: 'ai',
      name: 'アカウント帳',
      label: mode === 'write' ? 'アカウント帳を記す' : 'アカウント帳を見る',
    }),
  );
  const empty = categories.length ? '' : '<p class="hint">カテゴリがまだないよ</p>';
  return `${empty}<div class="tiles">${tiles.join('')}</div>`;
}
