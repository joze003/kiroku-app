import { boardHtml, type BoardMode } from '../board';
import { navigate } from '../router';
import { app } from '../state';

export function renderBoard(root: HTMLElement, mode: BoardMode): void {
  root.innerHTML = boardHtml(mode, app.categories);
  root.querySelectorAll<HTMLButtonElement>('[data-board]').forEach((button) => {
    button.addEventListener('click', () => {
      navigate(button.getAttribute('data-board') || '/', button.getAttribute('data-return') || undefined);
    });
  });
}
