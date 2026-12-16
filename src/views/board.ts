import { boardHtml, type BoardMode } from '../board';
import { isEva } from '../display';
import { navigate } from '../router';
import { app } from '../state';

export function renderBoard(root: HTMLElement, mode: BoardMode): void {
  root.innerHTML = boardHtml(mode, app.categories, { eva: isEva() });
  root.querySelectorAll<HTMLButtonElement>('[data-board]').forEach((button) => {
    button.addEventListener('click', () => {
      navigate(button.getAttribute('data-board') || '/', button.getAttribute('data-return') || undefined);
    });
  });
}
