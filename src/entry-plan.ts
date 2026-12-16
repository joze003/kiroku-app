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
