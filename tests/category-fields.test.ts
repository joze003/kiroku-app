import { describe, expect, it } from 'vitest';
import { appendOption, categoryEditorMarkup, categorySaveBarHtml, fieldCardHtml, fieldTypeBadge, moveOption, persistableField, removeOption } from '../src/views/categories';
import type { Category, FieldDef } from '../src/types';

const amount: FieldDef = { id: 'amount', label: '杯数', type: 'number', quick: true, unit: '杯', required: true };
const kind: FieldDef = {
  id: 'type',
  label: '種類',
  type: 'select',
  options: ['ビール', 'ワイン'],
  placeholder: '種類',
};

describe('field cards', () => {
  it('shows a one-line summary until the card is opened', () => {
    const closed = fieldCardHtml(amount, 1, 3, false);
    expect(closed).toContain('杯数');
    expect(closed).toContain('必須');
    expect(fieldTypeBadge(amount)).toBe('数字（杯）');
    expect(fieldTypeBadge({ type: 'select' })).toBe('選択');
    expect(closed).toContain('数字（杯）');
    expect(closed).toContain('▾');
    expect(closed).toContain('aria-label="上へ"');
    expect(closed).toContain('aria-label="下へ"');
    expect(closed).not.toContain('data-label');
    expect(closed).not.toContain('＋1');
    expect(closed).not.toContain('data-quick');

    const open = fieldCardHtml(amount, 0, 3, true);
    expect(open).toContain('▴');
    expect(open).toContain('data-label');
    expect(open).toContain('必須項目にする');
    expect(open).toContain('この項目を削除');
    expect(open).toContain('入力例（任意）');
    expect(open).toContain('stroke="currentColor"');
    expect(open).not.toContain('＋1');
    expect(open.indexOf('aria-label="上へ"')).toBeGreaterThan(open.indexOf('data-field-toggle'));
  });

  it('renders select options as removable chips instead of a comma field', () => {
    const html = fieldCardHtml(kind, 0, 1, true);
    expect(html).toContain('ビール');
    expect(html).toContain('ワイン');
    expect(html).toContain('新しい選択肢…');
    expect(html).toContain('>追加<');
    expect(html).toContain('data-remove-option="0"');
    expect(html).toContain('data-move-option="0"');
    expect(html).not.toContain('color-row');
    expect(html).toContain('value="種類"');
    expect(html).not.toContain('data-options');
    expect(html).not.toContain('、');
  });

  it('omits a blank placeholder and keeps quick settings by field type', () => {
    expect(persistableField({ ...amount, placeholder: '   ' }).placeholder).toBeUndefined();
    expect(persistableField(amount).quick).toBe(true);
    expect(persistableField(amount).unit).toBe('杯');
    const switched = persistableField({ ...amount, type: 'text' });
    expect(switched.quick).toBe(true);
    expect(switched.unit).toBeUndefined();
    expect(persistableField({ ...kind, placeholder: '' }).placeholder).toBeUndefined();
    expect(persistableField(kind).options).toEqual(['ビール', 'ワイン']);
    expect(persistableField(kind).placeholder).toBe('種類');
  });

  it('allows a text field to be selected for quick entry', () => {
    expect(persistableField({ id: 'place', label: '場所', type: 'text', quick: true })).toEqual({
      id: 'place',
      label: '場所',
      type: 'text',
      quick: true,
    });
  });

  it('allows a select field to be selected for quick entry', () => {
    expect(persistableField({ id: 'mood', label: '気分', type: 'select', options: ['よい'], quick: true })).toEqual({
      id: 'mood',
      label: '気分',
      type: 'select',
      quick: true,
      options: ['よい'],
    });
  });

  it('allows a date field to be selected for quick entry', () => {
    expect(persistableField({ id: 'date', label: '日付', type: 'date', quick: true })).toEqual({
      id: 'date',
      label: '日付',
      type: 'date',
      quick: true,
    });
  });
});

describe('option chips', () => {
  it('appends a trimmed option and skips blanks and duplicates', () => {
    expect(appendOption(['ビール'], '  ワイン  ')).toEqual(['ビール', 'ワイン']);
    expect(appendOption(['ビール'], '   ')).toBeNull();
    expect(appendOption(['ビール'], 'ビール')).toBeNull();
    expect(removeOption(['ビール', 'ワイン'], 0)).toEqual(['ワイン']);
    expect(moveOption(['ビール', 'ワイン', '日本酒'], 0, 1)).toEqual(['ワイン', 'ビール', '日本酒']);
    expect(moveOption(['ビール', 'ワイン'], 0, -1)).toEqual(['ビール', 'ワイン']);
  });
});

describe('category editor order', () => {
  const draft: Category = {
    id: 'cat',
    name: 'お酒',
    icon: '🍺',
    color: '#F4A261',
    secret: false,
    sort: 10,
    fields: [{ id: 'memo', label: 'メモ', type: 'text' }],
  };

  it('keeps the color picker closed and puts 項目 immediately after the icon', () => {
    const html = categoryEditorMarkup(draft);
    const icon = html.indexOf('<details class="icon-options">');
    const fields = html.indexOf('<h2>項目</h2>');
    const color = html.indexOf('color-options');
    expect(icon).toBeGreaterThan(-1);
    expect(fields).toBeGreaterThan(icon);
    expect(color).toBeGreaterThan(fields);
    expect(html.indexOf('id="cat-secret"')).toBeGreaterThan(color);
    expect(html).toContain('色を変更');
    expect(html).not.toContain('<details class="icon-options" open');
    expect(html).not.toContain('<details class="color-options" open');
    expect(html).toContain('class="color-row"');
  });
});

describe('category save bar', () => {
  it('puts 保存 on the left and キャンセル on the right', () => {
    const html = categorySaveBarHtml();
    expect(html.indexOf('>保存<')).toBeLessThan(html.indexOf('>キャンセル<'));
    expect(html).toContain('data-testid="save-category"');
    expect(html).not.toContain('>記す<');
  });
});
