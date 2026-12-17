import {
  clearDayOneMark,
  dayOneBadgeHtml,
  dayOneBulkSend,
  dayOneBulkShortcutUrl,
  dayOneShortcutDownloadHtml,
  discardDayOneQueue,
  openDayOneShortcut,
  rememberDayOneMarks,
} from '../dayone';
import { esc } from '../html';
import { entrySubtitle, entryTitle, formatTime, groupByDay, occurredAt, relativeDayHeading } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { app, saveEntry } from '../state';
import { toast } from '../toast';
import type { Category, Entry } from '../types';

const BULK_HINT = '選んだ記録を、一度にショートカットへ渡すよ。';

let selectionCategory = '';
let pendingNotice = '';
const selected = new Set<string>();

/** Start a bulk visit with an empty selection. A leftover one-at-a-time queue is dropped. */
export function prepareDayOneBulk(categoryId: string): void {
  selectionCategory = categoryId;
  selected.clear();
  pendingNotice = '';
  discardDayOneQueue();
}

function ensureSelection(categoryId: string, entries: Entry[]): void {
  if (selectionCategory !== categoryId) prepareDayOneBulk(categoryId);
  const unlinked = new Set(entries.filter((entry) => entry.dayOneLinked !== true).map((entry) => entry.id));
  for (const id of selected) {
    if (!unlinked.has(id)) selected.delete(id);
  }
}

function skipNotice(skipped: Entry[], category: Category, sent: boolean): string {
  const names = skipped.map((entry) => `「${entryTitle(entry, category)}」`).join('、');
  if (!sent) {
    if (skipped.length === 1) return `${names}の日時を入れてから送ってね`;
    return `${names}は日時がないので送れないよ`;
  }
  return `${names}は日時がないので飛ばしたよ`;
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
    <p class="dayone-hint" aria-live="polite">${esc(pendingNotice || BULK_HINT)}</p>
    ${dayOneShortcutDownloadHtml()}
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
    const button = scope.querySelector<HTMLButtonElement>('[data-testid="dayone-bulk-send"]');
    const countNode = scope.querySelector<HTMLElement>('[data-testid="dayone-selected-count"]');
    if (button) {
      button.textContent = `${count}件をDay Oneに送る`;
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
    const plan = dayOneBulkSend(entries, category, selected);
    const hint = root.querySelector<HTMLElement>('.dayone-hint');
    if (!plan.payloads.length) {
      if (!plan.skipped.length) return;
      pendingNotice = skipNotice(plan.skipped, category, false);
      if (hint) hint.textContent = pendingNotice;
      return;
    }
    pendingNotice = plan.skipped.length ? skipNotice(plan.skipped, category, true) : '';
    if (hint) hint.textContent = pendingNotice || BULK_HINT;
    for (const entry of plan.linked) selected.delete(entry.id);
    rememberDayOneMarks(plan.linked);
    for (const saved of plan.linked) {
      void saveEntry(saved).then(
        () => clearDayOneMark(saved.id),
        (saveError: unknown) => {
          console.error(saveError);
          toast('連携済みにできなかった');
        },
      );
    }
    paint();
    openDayOneShortcut(dayOneBulkShortcutUrl(plan.payloads));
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
