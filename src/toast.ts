import { esc } from './html';

let timer = 0;

export function toast(message: string, action?: { label: string; run: () => void }): void {
  const el = document.getElementById('toast');
  if (!el) return;
  window.clearTimeout(timer);
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  el.hidden = false;
  el.querySelector('button')?.addEventListener('click', () => {
    hideToast();
    action?.run();
  });
  timer = window.setTimeout(hideToast, 4200);
}

export function hideToast(): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}
