import { renderBoard } from './board';

export function renderHome(root: HTMLElement): void {
  const host = document.createElement('div');
  root.replaceChildren(host);
  renderBoard(host, 'write');
}
