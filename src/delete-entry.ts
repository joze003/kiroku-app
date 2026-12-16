import { confirmDialog } from './dialog';
import { deleteEntry, restoreDeletedEntry } from './state';
import { syncNow } from './sync/controller';
import { toast } from './toast';
import type { Entry } from './types';

const UNDO_MS = 6000;

export async function confirmDeleteEntry(entry: Entry): Promise<boolean> {
  const confirmed = await confirmDialog({
    title: 'この記録をけす？',
    ok: 'けす',
    danger: true,
    okTestId: 'delete-confirm',
  });
  if (!confirmed) return false;
  const snapshot: Entry = { ...entry, values: { ...entry.values } };
  await deleteEntry(snapshot.id, false);
  let settled = false;
  const commit = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    void syncNow();
  }, UNDO_MS);
  toast(
    'けしたよ',
    {
      label: '元にもどす',
      run: () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(commit);
        void restoreDeletedEntry(snapshot).then(
          () => toast('もどしたよ'),
          () => toast('もどせなかった'),
        );
      },
    },
    UNDO_MS,
  );
  return true;
}
