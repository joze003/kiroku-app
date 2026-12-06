import { esc } from '../html';
import { dayKey, formatDayHeading, occurredAt, sortedEntries } from '../model';
import { app } from '../state';
import { renderEntryList } from '../ui';

export function renderTimeline(root: HTMLElement): void {
  const ordered = sortedEntries(app.categories, app.entries);
  if (!ordered.length) {
    root.innerHTML = '';
    const host = document.createElement('div');
    root.append(host);
    renderEntryList(host, [], app.categories, '記録はまだないよ');
    return;
  }
  const groups: { key: string; ts: number; ids: string[] }[] = [];
  for (const entry of ordered) {
    const category = app.categories.find((item) => item.id === entry.categoryId);
    const when = category ? occurredAt(entry, category) : entry.createdAt;
    const key = dayKey(when);
    const last = groups[groups.length - 1];
    if (!last || last.key !== key) groups.push({ key, ts: when, ids: [entry.id] });
    else last.ids.push(entry.id);
  }
  root.innerHTML = groups
    .map(
      (group) =>
        `<section class="section"><h2>${esc(formatDayHeading(group.ts))}</h2><div data-day="${esc(group.key)}"></div></section>`,
    )
    .join('');
  if (app.secretEntryCount && !app.showSecrets) {
    root.insertAdjacentHTML('afterbegin', '<p class="hint">シークレットはふくめてないよ</p>');
  }
  for (const group of groups) {
    const host = root.querySelector<HTMLElement>(`[data-day="${group.key}"]`);
    if (!host) continue;
    const entries = group.ids
      .map((id) => ordered.find((entry) => entry.id === id))
      .filter((entry): entry is NonNullable<typeof entry> => !!entry);
    renderEntryList(host, entries, app.categories, '');
  }
}
