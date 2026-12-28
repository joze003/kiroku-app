import { isEva } from '../display';
import { esc } from '../html';
import { entryTitle, formatDayHeading, parseFieldDate, startOfDay } from '../model';
import { entryTally, formatTallyDigits } from '../tally';
import { renderBoard } from './board';
import { mountQuickEntry } from './quick-bar';
import { app } from '../state';
import { navigate } from '../router';

export function renderHome(root: HTMLElement): void {
  root.innerHTML = `<div data-upcoming-deadlines></div>
    <div class="ai-home-entry">
      <button type="button" class="ai-launch-btn" data-testid="open-ai-capture">
        <span class="ai-launch-mark" aria-hidden="true">AI</span>
        <span class="ai-launch-txt"><b>AIおまかせ登録</b><small>カメラ・スクショ・URL・メモからまとめて登録</small></span>
        <span class="ai-launch-go" aria-hidden="true">›</span>
      </button>
    </div>
    <div class="quick-slot" data-quick-host></div>
    <div data-board></div>`;
  root.querySelector('[data-testid="open-ai-capture"]')?.addEventListener('click', () => navigate('/ai-capture'));
  renderUpcomingDeadlines(root.querySelector<HTMLElement>('[data-upcoming-deadlines]'));
  const quick = root.querySelector<HTMLElement>('[data-quick-host]');
  const board = root.querySelector<HTMLElement>('[data-board]');
  if (quick) mountQuickEntry(quick);
  if (board) renderBoard(board, 'write');
  if (isEva()) root.insertAdjacentHTML('beforeend', tallyHtml());
}

function tallyHtml(): string {
  const tally = entryTally(app.categories, app.entries, new Date(), { hideSecrets: !app.showSecrets });
  const hidden = !app.showSecrets && app.secretEntryCount > 0;
  return `<section class="eva-tally-wrap" data-testid="eva-tallies" aria-label="記録の数">
    <div class="eva-tallies">
      <div><span class="eva-kicker">TOTAL // 累計</span><b data-testid="tally-total">${formatTallyDigits(tally.total)}</b></div>
      <div><span class="eva-kicker">MONTH // 今月</span><b data-testid="tally-month">${formatTallyDigits(tally.month)}</b></div>
      <div><span class="eva-kicker">STREAK // 連続</span><b data-testid="tally-streak">${formatTallyDigits(tally.streak)}</b></div>
    </div>
    ${hidden ? '<p class="hint" data-testid="tally-secrets">シークレットはふくめてないよ</p>' : ''}
  </section>`;
}

function renderUpcomingDeadlines(host: HTMLElement | null): void {
  if (!host) return;
  const today = startOfDay(Date.now());
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() + 7);
  endDate.setHours(23, 59, 59, 999);
  const end = endDate.getTime();
  const categories = new Map(app.categories.map((category) => [category.id, category]));
  const items = app.entries.flatMap((entry) => {
    if (entry.completed) return [];
    const category = categories.get(entry.categoryId);
    if (!category) return [];
    const due = category.fields
      .filter((field) => field.type === 'deadline')
      .map((field) => entry.values[field.id])
      .find((value): value is string => typeof value === 'string' && value.length > 0);
    if (!due) return [];
    const timestamp = parseFieldDate(due);
    if (!Number.isFinite(timestamp) || timestamp > end) return [];
    return [{ entry, category, timestamp }];
  }).sort((a, b) => a.timestamp - b.timestamp);
  if (!items.length) return;
  host.innerHTML = `<section class="deadline-soon"><h2>期限が近い・期限切れ</h2><ul>${items.map(({ entry, category, timestamp }) =>
    `<li><button type="button" class="deadline-item ${timestamp < today ? 'is-overdue' : ''}" data-deadline-entry="${esc(entry.id)}"><span>${timestamp < today ? '期限切れ' : esc(formatDayHeading(timestamp))}</span><strong>${esc(entryTitle(entry, category))}</strong><small>${esc(category.name)}</small></button></li>`,
  ).join('')}</ul></section>`;
  host.querySelectorAll<HTMLButtonElement>('[data-deadline-entry]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/e/${button.dataset.deadlineEntry || ''}`));
  });
}
