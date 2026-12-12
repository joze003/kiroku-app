import { matchingEntries } from '../model';
import { navigate } from '../router';
import { app } from '../state';
import { renderEntryList } from '../ui';
import { renderBoard } from './board';

export function renderBrowse(root: HTMLElement): void {
  const hidden = app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
  root.innerHTML = `<div class="view-find">
      <input data-testid="global-search" type="search" enterkeyhint="search" placeholder="記録をさがす" autocomplete="off" aria-label="記録をさがす" />
      <button type="button" class="all-records" data-testid="all-records">すべての記録</button>
    </div>
    ${hidden}
    <div id="board"></div>
    <div id="hits" hidden></div>`;
  const board = root.querySelector<HTMLElement>('#board');
  const hits = root.querySelector<HTMLElement>('#hits');
  const input = root.querySelector<HTMLInputElement>('[data-testid="global-search"]');
  if (!board || !hits || !input) return;
  const draw = () => {
    const query = input.value;
    if (query.trim()) {
      board.hidden = true;
      hits.hidden = false;
      renderEntryList(hits, matchingEntries(app.categories, app.entries, query), app.categories, '該当する記録はないよ');
      return;
    }
    hits.hidden = true;
    hits.replaceChildren();
    board.hidden = false;
    renderBoard(board, 'view');
  };
  input.addEventListener('input', draw);
  root.querySelector('[data-testid="all-records"]')?.addEventListener('click', () => navigate('/timeline', '/view'));
  draw();
}
