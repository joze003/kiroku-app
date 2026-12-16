import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardHtml } from '../src/board';
import { parseDisplayMode } from '../src/display';
import { BUILTINS } from '../src/model';
import { categoriesBarHtml } from '../src/render';
import { quickListRowHtml } from '../src/views/quick-bar';

const alcohol = BUILTINS.find((category) => category.builtin === 'alcohol')!;
const karaoke = BUILTINS.find((category) => category.builtin === 'karaoke')!;
const event = BUILTINS.find((category) => category.builtin === 'event')!;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('display mode', () => {
  it('treats anything other than eva as the normal theme', () => {
    expect(parseDisplayMode('eva')).toBe('eva');
    expect(parseDisplayMode('normal')).toBe('normal');
    expect(parseDisplayMode(null)).toBe('normal');
    expect(parseDisplayMode('light')).toBe('normal');
    expect(parseDisplayMode('')).toBe('normal');
  });
});

describe('eva layout', () => {
  it('puts 記す on the left of a quick row only in eva mode', () => {
    const eva = quickListRowHtml(alcohol, false, true);
    const normal = quickListRowHtml(alcohol, false, false);
    expect(eva.indexOf('data-quick-save')).toBeLessThan(eva.indexOf('quick-list-name'));
    expect(normal.indexOf('quick-list-name')).toBeLessThan(normal.indexOf('data-quick-save'));
    expect(quickListRowHtml(alcohol, true, true)).not.toContain('quick-list-icon');
    expect(quickListRowHtml(alcohol, true, false)).toContain('quick-list-icon');
  });

  it('adds unit codes and the category panel only in eva mode', () => {
    const categories = [alcohol, karaoke, event];
    const normal = boardHtml('write', categories);
    const eva = boardHtml('write', categories, { eva: true });
    expect(normal).not.toContain('tile-code');
    expect(normal).not.toContain('CATEGORY SELECT');
    expect(eva).toContain('>C-01<');
    expect(eva).toContain('>C-02<');
    expect(eva).toContain('>C-03<');
    expect(eva.indexOf('>C-01<')).toBeLessThan(eva.indexOf('>C-02<'));
    expect(eva).toContain('CATEGORY SELECT // カテゴリ');
    expect(eva).toContain('eva-hazard');
    expect(eva).toContain('aria-label="お酒を記す"');
  });

  it('adds an english subtitle on known screens only while eva is stored', () => {
    expect(categoriesBarHtml()).toContain('<h1>カテゴリ編集</h1>');
    expect(categoriesBarHtml()).not.toContain('CATEGORIES');
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'hibi-display' ? 'eva' : null),
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    expect(categoriesBarHtml()).toContain('<h1>カテゴリ編集<small>// CATEGORIES</small></h1>');
  });
});
