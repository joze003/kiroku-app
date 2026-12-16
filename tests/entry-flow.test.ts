import { describe, expect, it } from 'vitest';
import { BUILTINS, ICON_OPTIONS, todayISO } from '../src/model';
import { focusField, quickField } from '../src/entry-plan';
import { linkify } from '../src/html';
import { entryActionsHtml } from '../src/views/form';
import { quickListRowHtml } from '../src/views/quick-bar';
import type { Category, FieldDef } from '../src/types';

const alcohol = BUILTINS.find((category) => category.builtin === 'alcohol')!;
const karaoke = BUILTINS.find((category) => category.builtin === 'karaoke')!;
const event = BUILTINS.find((category) => category.builtin === 'event')!;
const night = BUILTINS.find((category) => category.builtin === 'night')!;

function category(fields: FieldDef[]): Category {
  return { id: 'cat_custom', name: '試し', icon: '📝', color: '#81B29A', secret: false, sort: 1, fields };
}

describe('entry actions', () => {
  it('puts 記す on the left and 連続で記す on the right for a new entry', () => {
    const html = entryActionsHtml(false);
    expect(html.indexOf('>記す<')).toBeLessThan(html.indexOf('連続で記す'));
    expect(html.indexOf('save-entry')).toBeLessThan(html.indexOf('save-continue'));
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
  });

  it('renders a selected date field as a native date input prefilled with today', () => {
    const day = category([{ id: 'day', label: '日付', type: 'date', quick: true }]);
    expect(quickField(day)?.id).toBe('day');
    expect(quickListRowHtml(day)).toContain(`type="date" value="${todayISO()}"`);
    expect(quickListRowHtml(day)).not.toContain('placeholder="日付"');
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

  it('uses the quick field of the built-in categories', () => {
    expect(quickField(alcohol)?.id).toBe('name');
    expect(quickField(night)?.id).toBe('count');
    expect(quickField(event)?.id).toBe('title');
    expect(quickField(karaoke)?.id).toBe('song');
  });
});
