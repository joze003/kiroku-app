import { isDayOneCategory } from './dayone';
import { occurredAt, pad } from './model';
import type { Category, Entry, Value } from './types';

/** Device-local time, so a phone in Asia/Tokyo does not shift the clock to UTC. */
export function formatCsvTimestamp(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function cell(value: string | number): string {
  let text = String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(value)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function valueText(value: Value | undefined): string | number {
  if (value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'はい' : 'いいえ';
  if (Array.isArray(value)) return value.join('・');
  return value;
}

export function recordsCsv(categories: Category[], entries: Entry[]): string {
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const fields = categories.flatMap((category) =>
    category.fields.map((field) => ({
      categoryId: category.id,
      fieldId: field.id,
      header: `${category.name} / ${field.label}`,
    })),
  );
  const rows = [
    ['カテゴリ', '記録日時', '状態', ...fields.map((field) => field.header)],
    ...[...entries]
      .filter((entry) => categoryById.has(entry.categoryId))
      .sort((a, b) => {
        const categoryA = categoryById.get(a.categoryId)!;
        const categoryB = categoryById.get(b.categoryId)!;
        return occurredAt(b, categoryB) - occurredAt(a, categoryA);
      })
      .map((entry) => {
        const category = categoryById.get(entry.categoryId)!;
        return [
          category.name,
          formatCsvTimestamp(occurredAt(entry, category)),
          category.history ? (entry.completed ? '完了' : '未完了') : isDayOneCategory(category) ? (entry.dayOneLinked === true ? '連携済み' : '未連携') : '',
          ...fields.map((field) => field.categoryId === category.id ? valueText(entry.values[field.fieldId]) : ''),
        ];
      }),
  ];
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
