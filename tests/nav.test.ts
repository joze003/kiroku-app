import { describe, expect, it } from 'vitest';
import { accountHref, boardHtml, categoryHref } from '../src/board';
import { TAB_LABELS, parseHash } from '../src/router';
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
    expect(parseHash('#/timeline/fav')).toEqual({ name: 'timeline', favorites: true });
    expect(parseHash('#/menu')).toEqual({ name: 'menu' });
  });

  it('makes every 記す tile add something, and every 見る tile open a list', () => {
    expect(categoryHref('write', alcohol.id)).toBe('/c/cat_alcohol/new');
    expect(categoryHref('view', alcohol.id)).toBe('/c/cat_alcohol');
    expect(accountHref('write')).toBe('/accounts/new');
    expect(accountHref('view')).toBe('/accounts');
  });

  it('marks 記す tiles and leaves 見る tiles free of counts', () => {
    const write = boardHtml('write', [alcohol]);
    const view = boardHtml('view', [alcohol]);
    expect(write).toContain('tile-mark');
    expect(write).toContain('tile-write-account');
    expect(write).toContain('>帳<');
    expect(write.indexOf('tile-write-cat_alcohol')).toBeLessThan(write.indexOf('tile-write-account'));
    expect(view).not.toContain('tile-mark');
    expect(view).not.toContain('件');
    expect(view).toContain('tile-view-account');
    expect(view.indexOf('tile-view-cat_alcohol')).toBeLessThan(view.indexOf('tile-view-account'));
    expect(view).toContain('/c/cat_alcohol"');
    expect(view).not.toContain('/c/cat_alcohol/new');
    expect(write).toContain('aria-label="お酒を記す"');
    expect(write).toContain('aria-label="アカウント帳を記す"');
    expect(view).toContain('aria-label="お酒を見る"');
    expect(view).toContain('aria-label="アカウント帳を見る"');
    expect(write).not.toContain('つける');
    expect(view).not.toContain('みる');
  });
});
