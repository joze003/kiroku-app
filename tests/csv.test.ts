import { describe, expect, it } from 'vitest';
import { formatCsvTimestamp, recordsCsv } from '../src/csv';
import { BUILTINS } from '../src/model';
import type { Entry } from '../src/types';

describe('record CSV export', () => {
  it('exports fields and history status while neutralizing formula-like text', () => {
    const category = { ...structuredClone(BUILTINS[0]!), history: true };
    const entry: Entry = {
      id: 'entry1',
      categoryId: category.id,
      createdAt: 0,
      updatedAt: 0,
      pinned: true,
      completed: true,
      values: { name: '=HYPERLINK("https://example.com")' },
    };
    const csv = recordsCsv([category], [entry]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"カテゴリ","記録日時","状態","お酒 / お酒の名前"');
    expect(csv).toContain(`"完了","'=HYPERLINK(""https://example.com"")"`);
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"")"`);
    expect(csv).toContain(`"${formatCsvTimestamp(0)}"`);
    expect(csv).not.toContain('.000Z');
  });
});
