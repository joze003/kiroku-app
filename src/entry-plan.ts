import { nowLocalDatetime, parseFieldDate, todayISO } from './model';
import type { Category, FieldDef, Value } from './types';

export function isTextLike(field: FieldDef): boolean {
  return field.type === 'text' || field.type === 'number';
}

/** First field to focus when a new entry opens, so the keyboard can come up. */
export function focusField(category: Category, filled?: Record<string, Value>): FieldDef | undefined {
  const blank = (field: FieldDef) => {
    if (!filled) return true;
    const value = filled[field.id];
    return value === undefined || value === '';
  };
  const required = category.fields.find((field) => field.required);
  if (required && isTextLike(required)) {
    if (blank(required)) return required;
    const next = category.fields.find((field) => field.required && isTextLike(field) && blank(field));
    return next ?? required;
  }
  const first = category.fields.find(isTextLike);
  if (!first) return undefined;
  if (blank(first)) return first;
  const next = category.fields.find((field) => isTextLike(field) && blank(field));
  return next ?? first;
}

/**
 * The single field a quick-entry line can fill.
 * The explicitly selected field wins; old categories fall back to a useful text/number/select field.
 */
export function quickField(category: Category): FieldDef | undefined {
  const selected = category.fields.find((field) => field.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(field.type));
  if (selected) return selected;
  const requiredFill = category.fields.find((field) => field.required && isTextLike(field));
  if (requiredFill) return requiredFill;
  const blocking = category.fields.some((field) => field.required && field.type !== 'date');
  if (blocking) return category.fields.find(isTextLike);
  return category.fields.find((field) => field.type === 'text')
    ?? category.fields.find((field) => field.type === 'number')
    ?? category.fields.find((field) => ['select', 'select-add'].includes(field.type) && !!field.options?.length)
    ?? category.fields.find((field) => field.type === 'date');
}

export type QuickPlan =
  | { action: 'save'; values: Record<string, Value> }
  | { action: 'form'; values: Record<string, Value> }
  | { action: 'invalid'; message: string };

function parseQuickNumber(text: string): number | null {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function dateDefaults(category: Category, now: Date): Record<string, Value> {
  const values: Record<string, Value> = {};
  for (const field of category.fields) {
    if (field.type === 'date') values[field.id] = field.withTime ? nowLocalDatetime(now) : todayISO(now);
  }
  return values;
}

/** Map one typed line onto a new entry, or hand the rest to the full form. */
export function planQuickEntry(category: Category, raw: string, now = new Date()): QuickPlan {
  const text = raw.trim();
  if (!text) return { action: 'invalid', message: '書いてね' };
  const values = dateDefaults(category, now);
  const target = quickField(category);
  if (target?.type === 'number') {
    const number = parseQuickNumber(text);
    if (number === null) return { action: 'invalid', message: '数字を入れてね' };
    values[target.id] = number;
  } else if (target?.type === 'text') {
    values[target.id] = text;
  } else if (target?.type === 'select' || target?.type === 'select-add') {
    if (target.type === 'select' && !target.options?.includes(text)) return { action: 'invalid', message: '選択肢から選んでね' };
    values[target.id] = text;
  } else if (target?.type === 'date') {
    const format = target.withTime ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
    if (!format.test(text) || Number.isNaN(parseFieldDate(text))) return { action: 'invalid', message: '日付を選んでね' };
    values[target.id] = text;
  }
  const unmet = category.fields.some((field) => field.required && (values[field.id] === undefined || values[field.id] === ''));
  if (unmet || !target) return { action: 'form', values };
  return { action: 'save', values };
}
