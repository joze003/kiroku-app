import { groupByDay, matchingEntries } from '../model';
import { navigate } from '../router';
import { app } from '../state';
import { renderDayGroups } from '../ui';
import { renderBoard } from './board';

export function renderBrowse(root: HTMLElement): void {
  const hidden = app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
  root.innerHTML = `<div class="view-find">
      <input data-testid="global-search" type="search" enterkeyhint="search" placeholder="記録をさがす" autocomplete="off" aria-label="記録をさがす" />
      <p class="search-count" data-testid="global-search-count" aria-live="polite"></p>
      <div class="chips">
        <button type="button" class="chip" data-testid="all-records">すべての記録</button>
        <button type="button" class="chip" data-testid="open-calendar">暦</button>
        <button type="button" class="chip" data-testid="open-recap">ふりかえり</button>
      </div>
    </div>
    ${hidden}
    <div id="board"></div>
    <div id="hits" hidden></div>`;
  const board = root.querySelector<HTMLElement>('#board');
  const hits = root.querySelector<HTMLElement>('#hits');
  const input = root.querySelector<HTMLInputElement>('[data-testid="global-search"]');
  const count = root.querySelector<HTMLElement>('[data-testid="global-search-count"]');
  if (!board || !hits || !input) return;
  const draw = () => {
    const query = input.value;
    if (query.trim()) {
      const matched = matchingEntries(app.categories, app.entries, query);
      if (count) count.textContent = `検索結果 ${matched.length}件`;
      board.hidden = true;
      hits.hidden = false;
      renderDayGroups(hits, groupByDay(app.categories, matched), app.categories, '該当する記録はないよ', Date.now(), false, true);
      return;
    }
    if (count) count.textContent = '';
    hits.hidden = true;
    hits.replaceChildren();
    board.hidden = false;
    renderBoard(board, 'view');
  };
  input.addEventListener('input', draw);
  root.querySelector('[data-testid="open-recap"]')?.addEventListener('click', () => navigate('/stats', '/view'));
  root.querySelector('[data-testid="all-records"]')?.addEventListener('click', () => navigate('/timeline', '/view'));
  root.querySelector('[data-testid="open-calendar"]')?.addEventListener('click', () => navigate('/calendar', '/view'));
  draw();
}
