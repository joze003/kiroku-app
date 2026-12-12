import { describe, expect, it } from 'vitest';
import { importAesKey } from '../src/crypto';
import { BUILTINS } from '../src/model';
import { categoryToStored, decryptCategory, decryptEntry, encryptCategory, encryptEntry, entryToStored } from '../src/vault';
import type { Entry } from '../src/types';

describe('history completion storage', () => {
  it('preserves category history and completed entry state in plain and encrypted records', async () => {
    const category = { ...structuredClone(BUILTINS[0]!), history: true };
    expect((await decryptCategory(categoryToStored(category), null)).history).toBe(true);

    const secretCategory = { ...structuredClone(BUILTINS.find((item) => item.secret)!), history: true };
    const key = await importAesKey(crypto.getRandomValues(new Uint8Array(32)));
    const encryptedCategory = await encryptCategory(secretCategory, key);
    expect((await decryptCategory(encryptedCategory, key)).history).toBe(true);
    expect(encryptedCategory).not.toHaveProperty('history');

    const entry: Entry = {
      id: 'entry1',
      categoryId: category.id,
      createdAt: 1,
      updatedAt: 2,
      pinned: false,
      completed: true,
      values: {},
    };
    expect((await decryptEntry(entryToStored(entry), null)).completed).toBe(true);
    const encryptedEntry = await encryptEntry(entry, key);
    expect((await decryptEntry(encryptedEntry, key)).completed).toBe(true);
    expect(encryptedEntry).not.toHaveProperty('completed');
  });
});
