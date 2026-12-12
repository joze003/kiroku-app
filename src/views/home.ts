import { renderBoard } from './board';
import { mountQuickEntry } from './quick-bar';

export function renderHome(root: HTMLElement): void {
  root.innerHTML = '<div class="quick-slot" data-quick-host></div><div data-board></div>';
  const quick = root.querySelector<HTMLElement>('[data-quick-host]');
  const board = root.querySelector<HTMLElement>('[data-board]');
  if (quick) mountQuickEntry(quick);
  if (board) renderBoard(board, 'write');
}
