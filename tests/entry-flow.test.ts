import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTINS, ICON_OPTIONS, todayISO } from '../src/model';
import { focusField, planQuickEntry, quickField } from '../src/entry-plan';
import { linkify } from '../src/html';
import { entryActionsHtml } from '../src/views/form';
import { quickEntryHtml, quickListRowHtml } from '../src/views/quick-bar';
import { quickCategoryId, resolveQuickCategoryId, setQuickCategoryId } from '../src/quick-pref';
import type { Category, FieldDef } from '../src/types';

const alcohol = BUILTINS.find((category) => category.builtin === 'alcohol')!;
const karaoke = BUILTINS.find((category) => category.builtin === 'karaoke')!;
const event = BUILTINS.find((category) => category.builtin === 'event')!;
const night = BUILTINS.find((category) => category.builtin === 'night')!;
const now = new Date(2026, 11, 12, 9, 30);

function category(fields: FieldDef[]): Category {
  return { id: 'cat_custom', name: '試し', icon: '📝', color: '#81B29A', secret: false, sort: 1, fields };
}

describe('entry actions', () => {
  it('puts 記す on the left and 連続で記す on the right for a new entry', () => {
    const html = entryActionsHtml(false);
    expect(html.indexOf('>記す<')).toBeLessThan(html.indexOf('連続で記す'));
    expect(html.indexOf('save-entry')).toBeLessThan(html.indexOf('save-continue'));
  });

  it('puts 記す on the left of the quick-entry bar', () => {
    const html = quickEntryHtml([{ id: 'cat_alcohol', name: 'お酒' }], 'cat_alcohol');
    expect(html.indexOf('data-testid="quick-save"')).toBeLessThan(html.indexOf('data-testid="quick-input"'));
    expect(html.indexOf('data-testid="quick-input"')).toBeLessThan(html.indexOf('data-testid="quick-category"'));
    expect(html.indexOf('>記す<')).toBeLessThan(html.indexOf('<select'));
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('↕');
    expect(html).not.toContain('▾');
  });

  it('shows only 記す while editing', () => {
    const html = entryActionsHtml(true);
    expect(html).toContain('>記す<');
    expect(html).not.toContain('連続で記す');
    expect(entryActionsHtml(true, true)).toContain('連続で記す');
  });
});

describe('focus field', () => {
  it('uses the category editor selected field for the quick list', () => {
    const selected = category([
      { id: 'memo', label: 'メモ', type: 'text' },
      { id: 'place', label: '場所', type: 'text', quick: true },
    ]);
    expect(quickField(selected)?.id).toBe('place');
  });

  it('focuses the first required text or number', () => {
    expect(focusField(alcohol)?.id).toBe('name');
    expect(focusField(category([{ id: 'n', label: '回数', type: 'number', required: true }]))?.id).toBe('n');
  });

  it('focuses the first text or number when nothing is required or the first required field is not text', () => {
    expect(focusField(night)?.id).toBe('count');
    expect(
      focusField(
        category([
          { id: 'kind', label: '種類', type: 'select', required: true, options: ['a'] },
          { id: 'memo', label: 'メモ', type: 'text' },
        ]),
      )?.id,
    ).toBe('memo');
  });

  it('moves to the next empty required text when the first one is already filled', () => {
    const both = category([
      { id: 'song', label: '曲名', type: 'text', required: true },
      { id: 'artist', label: 'アーティスト', type: 'text', required: true },
    ]);
    expect(focusField(both, { song: '曲' })?.id).toBe('artist');
  });
});

describe('quick entry plan', () => {
  it('includes a date-specific category icon', () => {
    expect(ICON_OPTIONS).toContainEqual({ icon: '💑', name: 'デート' });
  });

  it('renders select choices in the quick list and stores the selected value', () => {
    const mood = category([{ id: 'mood', label: '気分', type: 'select', options: ['晴れ模様', '雨'], quick: true }]);
    expect(quickListRowHtml(mood)).toContain('data-select-option="晴れ模様"');
    expect(quickListRowHtml(mood)).toContain('>晴れ</button>');
    expect(quickListRowHtml(mood)).toContain('data-select-option="雨"');
    expect(quickListRowHtml(mood)).not.toContain('data-quick-move');
    expect(planQuickEntry(mood, '晴れ', now)).toEqual({ action: 'invalid', message: '選択肢から選んでね' });
    expect(planQuickEntry(mood, '晴れ模様', now)).toEqual({ action: 'save', values: { mood: '晴れ模様' } });
    expect(planQuickEntry(mood, '曇り', now)).toEqual({ action: 'invalid', message: '選択肢から選んでね' });
  });

  it('renders a selected date field as a native date input prefilled with today', () => {
    const day = category([{ id: 'day', label: '日付', type: 'date', quick: true }]);
    expect(quickField(day)?.id).toBe('day');
    expect(quickListRowHtml(day)).toContain(`type="date" value="${todayISO()}"`);
    expect(quickListRowHtml(day)).not.toContain('placeholder="日付"');
    expect(planQuickEntry(day, '2026-12-13', now)).toEqual({ action: 'save', values: { day: '2026-12-13' } });
  });

  it('links only safe HTTP URLs in recorded text', () => {
    expect(linkify('https://example.com/a?b=1。')).toBe(
      '<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer">https://example.com/a?b=1</a>。',
    );
    expect(linkify('javascript:alert(1)')).toBe('javascript:alert(1)');
    expect(linkify('www.example.com')).toContain('href="https://www.example.com"');
  });

  it('uses the emoji in icon mode and limits category labels to six characters', () => {
    const longName = { ...alcohol, name: 'お酒カテゴリ長い' };
    expect(quickListRowHtml(longName)).toContain('>お酒カテゴリ</span>');
    expect(quickListRowHtml(longName, true)).toContain('>🍺</span>');
  });

  it('saves a single required text and refreshes dates', () => {
    const plan = planQuickEntry(event, ' 同窓会 ', now);
    expect(plan).toEqual({ action: 'save', values: { title: '同窓会', at: '2026-12-12T09:30' } });
    expect(quickField(alcohol)?.id).toBe('name');
    expect(planQuickEntry(alcohol, 'ハイボール', now)).toEqual({ action: 'save', values: { name: 'ハイボール' } });
  });

  it('saves a note when the category has no required field', () => {
    expect(quickField(night)?.id).toBe('count');
    expect(planQuickEntry(night, '2', now)).toEqual({
      action: 'save',
      values: { at: '2026-12-12', count: 2 },
    });
  });

  it('saves a required number and rejects text', () => {
    const weight = category([{ id: 'kg', label: '体重', type: 'number', required: true, unit: 'kg' }]);
    expect(planQuickEntry(weight, '60.5', now)).toEqual({ action: 'save', values: { kg: 60.5 } });
    expect(planQuickEntry(weight, 'おおめ', now)).toEqual({ action: 'invalid', message: '数字を入れてね' });
  });

  it('opens the full form when one line cannot cover every required field', () => {
    const song = {
      ...karaoke,
      fields: karaoke.fields.map((field) => (field.id === 'artist' ? { ...field, required: true } : field)),
    };
    expect(planQuickEntry(song, 'テストソング', now)).toEqual({
      action: 'form',
      values: { song: 'テストソング' },
    });
    const picked = category([
      { id: 'kind', label: '種類', type: 'select', required: true, options: ['a'] },
      { id: 'memo', label: 'メモ', type: 'text' },
    ]);
    expect(planQuickEntry(picked, 'メモ', now)).toEqual({ action: 'form', values: { memo: 'メモ' } });
  });

  it('asks for text when the line is blank', () => {
    expect(planQuickEntry(alcohol, '   ', now)).toEqual({ action: 'invalid', message: '書いてね' });
  });
});

describe('quick category preference', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    setQuickCategoryId('');
  });

  it('keeps the saved category and falls back when it is missing', () => {
    setQuickCategoryId('cat_karaoke');
    expect(quickCategoryId()).toBe('cat_karaoke');
    expect(resolveQuickCategoryId(['cat_alcohol', 'cat_karaoke'])).toBe('cat_karaoke');
    expect(resolveQuickCategoryId(['cat_alcohol'])).toBe('cat_alcohol');
    expect(resolveQuickCategoryId(['cat_alcohol'], '')).toBe('cat_alcohol');
    expect(resolveQuickCategoryId([])).toBe('');
  });

  it('remembers the choice for this visit when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    setQuickCategoryId('cat_event');
    expect(quickCategoryId()).toBe('cat_event');
  });
});
