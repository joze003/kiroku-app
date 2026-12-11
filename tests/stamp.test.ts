import { describe, expect, it } from 'vitest';
import { monthKanji, stampFor, stampTone, warekiHeading, weekdayKanji } from '../src/present';

describe('stampFor', () => {
  it('maps the built-in emoji to seals', () => {
    expect(stampFor({ icon: '🍺', name: 'お酒', builtin: 'alcohol' })).toBe('酒');
    expect(stampFor({ icon: '🎤', name: 'カラオケ', builtin: 'karaoke' })).toBe('歌');
    expect(stampFor({ icon: '📅', name: 'イベント', builtin: 'event' })).toBe('催');
    expect(stampFor({ icon: '🌙', name: '夜の記録', builtin: 'night', secret: true })).toBe('夜');
  });

  it('falls back to the first character of the name', () => {
    expect(stampFor({ icon: '🦄', name: '夢日記' })).toBe('夢');
    expect(stampFor({ icon: '??', name: '  コーヒー' })).toBe('コ');
    expect(stampFor({ icon: '', name: '' })).toBe('記');
  });

  it('keeps a kanji the person already chose', () => {
    expect(stampFor({ icon: '酒', name: 'お酒' })).toBe('酒');
  });

  it('paints alcohol vermilion and the rest indigo', () => {
    expect(stampTone({ icon: '🍺', name: 'お酒', builtin: 'alcohol' })).toBe('shu');
    expect(stampTone({ icon: '🎤', name: 'カラオケ' })).toBe('ai');
    expect(stampTone({ icon: '☕', name: 'コーヒー' })).toBe('ai');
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
