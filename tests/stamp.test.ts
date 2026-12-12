import { describe, expect, it } from 'vitest';
import { monthKanji, stampFor, stampTone, warekiHeading, weekdayKanji } from '../src/present';
import { ADDITIONAL_ICON_OPTIONS, normalizeStamp } from '../src/model';

describe('stampFor', () => {
  it('offers 20 additional named icon choices including 美 and 映像', () => {
    expect(ADDITIONAL_ICON_OPTIONS).toHaveLength(20);
    expect(ADDITIONAL_ICON_OPTIONS).toContainEqual({ icon: '🎨', name: '美' });
    expect(ADDITIONAL_ICON_OPTIONS).toContainEqual({ icon: '🎬', name: '映像' });
  });

  it('maps the built-in emoji to seals', () => {
    expect(stampFor({ icon: '🍺', name: 'お酒', builtin: 'alcohol' })).toBe('酒');
    expect(stampFor({ icon: '🎤', name: 'カラオケ', builtin: 'karaoke' })).toBe('歌');
    expect(stampFor({ icon: '📅', name: 'イベント', builtin: 'event' })).toBe('催');
    expect(stampFor({ icon: '🌙', name: '夜の記録', builtin: 'night', secret: true })).toBe('夜');
    expect(stampFor({ icon: '🎨', name: '美' })).toBe('美');
    expect(stampFor({ icon: '🎬', name: '映像' })).toBe('映');
  });

  it('falls back to the first character of the name', () => {
    expect(stampFor({ icon: '🦄', name: '夢日記' })).toBe('夢');
    expect(stampFor({ icon: '??', name: '  コーヒー' })).toBe('コ');
    expect(stampFor({ icon: '', name: '' })).toBe('記');
  });

  it('keeps a kanji the person already chose', () => {
    expect(stampFor({ icon: '酒', name: 'お酒' })).toBe('酒');
    expect(stampFor({ icon: '🍺', name: 'お酒', stamp: '麦' })).toBe('麦');
    expect(stampFor({ icon: '🍺', name: 'お酒', stamp: '麦' }, true)).toBe('麦');
  });

  it('paints alcohol vermilion and the rest indigo', () => {
    expect(stampTone({ icon: '🍺', name: 'お酒', builtin: 'alcohol' })).toBe('shu');
    expect(stampTone({ icon: '🎤', name: 'カラオケ' })).toBe('ai');
    expect(stampTone({ icon: '☕', name: 'コーヒー' })).toBe('ai');
  });
});

describe('normalizeStamp', () => {
  it('keeps only one trimmed character', () => {
    expect(normalizeStamp(' 麦 ')).toBe('麦');
    expect(normalizeStamp('二文字')).toBeUndefined();
  });
});

describe('wareki', () => {
  it('formats the notebook date', () => {
    const date = new Date(2026, 11, 11);
    expect(warekiHeading(date)).toBe('令和八年 十二月');
    expect(monthKanji(date)).toBe('十二月');
    expect(weekdayKanji(date)).toBe('金');
  });
});
