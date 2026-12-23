import { describe, expect, it } from 'vitest';
import { boardHtml, categoryHref } from '../src/board';
import { categoriesBarHtml, categoryBrowseBarHtml } from '../src/render';
import { TAB_LABELS, parseHash } from '../src/router';
import { CATEGORIES_TITLE, categoryLineHtml } from '../src/views/categories';
import { MENU_LINKS } from '../src/views/menu';
import { BUILTINS } from '../src/model';
import type { Category } from '../src/types';

const alcohol: Category = {
  id: 'cat_alcohol',
  builtin: 'alcohol',
  name: 'お酒',
  icon: '🍺',
  color: '#F4A261',
  secret: false,
  sort: 10,
  fields: [],
};

describe('two-tab board', () => {
  it('keeps calendar and stats routes, and adds 見る', () => {
    expect(TAB_LABELS.home).toBe('記す');
    expect(TAB_LABELS.view).toBe('見る');
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/view')).toEqual({ name: 'view' });
    expect(parseHash('#/calendar')).toEqual({ name: 'calendar' });
    expect(parseHash('#/stats')).toEqual({ name: 'stats' });
    expect(parseHash('#/timeline')).toEqual({ name: 'timeline' });
    expect(parseHash('#/timeline/fav')).toEqual({ name: 'timeline' });
    expect(parseHash('#/menu')).toEqual({ name: 'menu' });
    expect(parseHash('#/notifications')).toEqual({ name: 'notifications' });
  });

  it('makes every 記す tile add something, and every 見る tile open a list', () => {
    expect(categoryHref('write', alcohol.id)).toBe('/c/cat_alcohol/new');
    expect(categoryHref('view', alcohol.id)).toBe('/c/cat_alcohol');
    const accounts = BUILTINS.find((category) => category.id === 'cat_accounts')!;
    expect(categoryHref('write', accounts.id)).toBe('/c/cat_accounts/new');
    expect(categoryHref('view', accounts.id)).toBe('/c/cat_accounts');
  });

  it('shows the account category as an ordinary category tile', () => {
    const accounts = BUILTINS.find((category) => category.id === 'cat_accounts')!;
    const write = boardHtml('write', [alcohol, accounts]);
    const view = boardHtml('view', [alcohol, accounts]);
    expect(write).toContain('tile-mark');
    expect(write).toContain('tile-write-cat_accounts');
    expect(write).not.toContain('tile-write-account');
    expect(write.indexOf('tile-write-cat_alcohol')).toBeLessThan(write.indexOf('tile-write-cat_accounts'));
    expect(view).not.toContain('tile-mark');
    expect(view).not.toContain('件');
    expect(view).toContain('tile-view-cat_accounts');
    expect(view).not.toContain('tile-view-account');
    expect(view.indexOf('tile-view-cat_alcohol')).toBeLessThan(view.indexOf('tile-view-cat_accounts'));
    expect(view).toContain('/c/cat_alcohol"');
    expect(view).not.toContain('/c/cat_alcohol/new');
    expect(write).toContain('aria-label="お酒を記す"');
    expect(write).toContain('aria-label="アカウントを記す"');
    expect(view).toContain('aria-label="お酒を見る"');
    expect(view).toContain('aria-label="アカウントを見る"');
    expect(write).not.toContain('つける');
    expect(view).not.toContain('みる');
  });
});

describe('category edit entry points', () => {
  it('names settings and the category list カテゴリ編集', () => {
    expect(MENU_LINKS.find(([href]) => href === '/categories')?.[2]).toBe('カテゴリ編集');
    expect(CATEGORIES_TITLE).toBe('カテゴリ編集');
    const bar = categoriesBarHtml();
    expect(bar).toContain('<h1>カテゴリ編集</h1>');
    expect(bar).not.toContain('<h1>カテゴリ</h1>');
  });

  it('keeps 編集 out of the 見る category header', () => {
    const bar = categoryBrowseBarHtml(alcohol.id);
    expect(bar).toContain('data-testid="add-entry"');
    expect(bar).toContain('aria-label="記録を追加"');
    expect(bar).toContain('data-testid="nav-settings"');
    expect(bar).toContain('aria-label="戻る"');
    expect(bar).not.toContain('編集');
    expect(bar).not.toContain('header-edit');
    expect(bar).not.toContain('edit-category');
  });

  it('opens edit from the category row and leaves reorder buttons separate', () => {
    const row = categoryLineHtml(alcohol, 1, 3);
    expect(row).toContain('data-edit="cat_alcohol"');
    expect(row).toContain('aria-label="お酒を編集"');
    expect(row).toContain('class="chev" aria-hidden="true">›</span>');
    expect(row).not.toContain('>編集<');
    expect(row).not.toContain('/c/cat_alcohol');
    expect(row).not.toContain('class="cat-edit"');
    expect(row).toContain('data-move="-1"');
    expect(row).toContain('data-move="1"');
    expect(row).not.toContain('disabled');

    const first = categoryLineHtml(alcohol, 0, 2);
    expect(first).toMatch(/data-move="-1"[^>]*disabled/);
    expect(first).not.toMatch(/data-move="1"[^>]*disabled/);

    const last = categoryLineHtml(alcohol, 1, 2);
    expect(last).toMatch(/data-move="1"[^>]*disabled/);
    expect(last).not.toMatch(/data-move="-1"[^>]*disabled/);
  });
});
