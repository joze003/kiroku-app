import {
  clearDayOneMark,
  dayOneBadgeHtml,
  dayOnePayload,
  dayOneSendPlan,
  dayOneShortcutUrl,
  openDayOneShortcut,
  readDayOneQueue,
  rememberDayOneMark,
  writeDayOneQueue,
} from '../dayone';
import { esc } from '../html';
import { entrySubtitle, entryTitle, formatTime, groupByDay, occurredAt, relativeDayHeading } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { app, saveEntry } from '../state';
import { toast } from '../toast';
import type { Category, Entry } from '../types';

let selectionCategory = '';
const selected = new Set<string>();

/** Start a bulk visit. A leftover queue is selected again so the rest can be sent. */
export function prepareDayOneBulk(categoryId: string): void {
  selectionCategory = categoryId;
  selected.clear();
  const queue = readDayOneQueue();
  if (queue?.categoryId !== categoryId) return;
  for (const id of queue.pendingIds) selected.add(id);
}

function ensureSelection(categoryId: string, entries: Entry[]): void {
  if (selectionCategory !== categoryId) prepareDayOneBulk(categoryId);
  const unlinked = new Set(entries.filter((entry) => entry.dayOneLinked !== true).map((entry) => entry.id));
  for (const id of selected) {
    if (!unlinked.has(id)) selected.delete(id);
  }
}

export function renderDayOneBulk(root: HTMLElement, categoryId: string): void {
  const category = app.categories.find((item) => item.id === categoryId);
  if (!category) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const entries = app.entries.filter((entry) => entry.categoryId === category.id);
  ensureSelection(category.id, entries);
  const unlinked = entries.filter((entry) => entry.dayOneLinked !== true);
  const groups = groupByDay([category], entries);
  const list = groups.length
    ? groups
        .map(
          (group) =>
            `<section class="section"><h2>${esc(relativeDayHeading(group.ts))}</h2><ul class="ruled">${group.entries
              .map((entry) => rowHtml(entry, category))
              .join('')}</ul></section>`,
        )
        .join('')
    : '<div class="empty"><p>記録はまだないよ</p></div>';
  root.innerHTML = `<div class="dayone-tools">
      <button type="button" class="btn ghost" data-testid="dayone-select-unlinked">未連携をすべて選ぶ</button>
      <span class="dayone-count" data-testid="dayone-unlinked-count">未連携 ${unlinked.length}件</span>
    </div>
    <p class="dayone-hint">ショートカットは1件ずつ開くよ。戻ってきたら、もう一度押してね。</p>
    ${list}
    <div class="entry-actions dayone-sendbar">
      <div class="entry-actions-row">
        <button type="button" class="btn" data-testid="dayone-bulk-send"></button>
        <span class="dayone-selected" data-testid="dayone-selected-count"></span>
      </div>
    </div>`;
  const screen = root.closest('.screen');
  const scope: ParentNode = screen ?? root;
  const bar = root.querySelector<HTMLElement>('.dayone-sendbar');
  const tabbar = screen?.querySelector('.tabbar');
  if (bar && screen && tabbar) screen.insertBefore(bar, tabbar);
  else if (bar && screen) screen.append(bar);

  const paint = () => {
    const count = [...selected].filter((id) => unlinked.some((entry) => entry.id === id)).length;
    const queue = readDayOneQueue();
    const continuing = !!queue && queue.categoryId === category.id && queue.pendingIds.length > 0 && queue.pendingIds.every((id) => selected.has(id));
    const button = scope.querySelector<HTMLButtonElement>('[data-testid="dayone-bulk-send"]');
    const countNode = scope.querySelector<HTMLElement>('[data-testid="dayone-selected-count"]');
    if (button) {
      button.textContent = continuing ? `つづけて送る（あと${count}件）` : `${count}件をDay Oneに送る`;
      button.disabled = count === 0;
    }
    if (countNode) countNode.textContent = `${count}件を選択中`;
    root.querySelectorAll<HTMLInputElement>('[data-pick]').forEach((input) => {
      input.checked = selected.has(input.dataset.pick || '');
    });
  };

  root.querySelectorAll<HTMLInputElement>('[data-pick]').forEach((input) => {
    input.addEventListener('change', () => {
      const id = input.dataset.pick || '';
      if (!id || input.disabled) return;
      if (input.checked) selected.add(id);
      else selected.delete(id);
      paint();
    });
  });
  root.querySelector('[data-testid="dayone-select-unlinked"]')?.addEventListener('click', () => {
    const ids = unlinked.map((entry) => entry.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
    if (allOn) {
      for (const id of ids) selected.delete(id);
    } else {
      for (const id of ids) selected.add(id);
    }
    paint();
  });
  scope.querySelector('[data-testid="dayone-bulk-send"]')?.addEventListener('click', () => {
    const plan = dayOneSendPlan(entries, category, selected);
    if (!plan.next) return;
    const payload = dayOnePayload(plan.next, category);
    const error = root.querySelector<HTMLElement>('.dayone-hint');
    if (!payload) {
      if (error) error.textContent = `「${entryTitle(plan.next, category)}」の日時を入れてから送ってね`;
      return;
    }
    selected.delete(plan.next.id);
    for (const id of plan.pendingIds) selected.add(id);
    writeDayOneQueue(plan.pendingIds.length ? { categoryId: category.id, pendingIds: plan.pendingIds } : null);
    const saved: Entry = { ...plan.next, updatedAt: Date.now(), dayOneLinked: true, values: { ...plan.next.values } };
    rememberDayOneMark(saved);
    void saveEntry(saved).then(
      () => clearDayOneMark(saved.id),
      (saveError: unknown) => {
        console.error(saveError);
        toast('連携済みにできなかった');
      },
    );
    paint();
    openDayOneShortcut(dayOneShortcutUrl(payload));
  });
  paint();
}

function rowHtml(entry: Entry, category: Category): string {
  const linked = entry.dayOneLinked === true;
  const when = occurredAt(entry, category);
  return `<li class="ruled-row">
    <label class="dayone-pick${linked ? ' is-linked' : ''}">
      <input type="checkbox" class="dayone-check" data-pick="${esc(entry.id)}" ${linked ? 'disabled' : ''} aria-label="${esc(entryTitle(entry, category))}を選ぶ" />
      <span class="t">${esc(formatTime(when))}</span>
      <span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>
      <span class="ti">${esc(entryTitle(entry, category))}<span class="me">${esc(entrySubtitle(entry, category))}</span></span>
      ${dayOneBadgeHtml(linked)}
    </label>
  </li>`;
}
