import { confirmDialog } from './dialog';
import { deleteEntry } from './state';
import type { Entry } from './types';

export async function confirmDeleteEntry(entry: Entry): Promise<boolean> {
  const confirmed = await confirmDialog({
    title: 'この記録をけす？',
    ok: 'けす',
    danger: true,
    okTestId: 'delete-confirm',
  });
  if (!confirmed) return false;
  await deleteEntry(entry.id);
  return true;
}
