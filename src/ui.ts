import { esc, safeColor } from './html';
import { entrySubtitle, entryTitle, formatTime, occurredAt } from './model';
import { navigate } from './router';
import { togglePin } from './state';
import type { Category, Entry } from './types';

export function pinPadHtml(): string {
  const key = (digit: number) =>
    `<button type="button" class="key" data-testid="pin-${digit}" data-digit="${digit}">${digit}</button>`;
  return `<div class="pad">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}
    <span></span>
    ${key(0)}
    <button type="button" class="key key-muted" data-testid="pin-del" aria-label="一文字けす">⌫</button>
  </div>`;
}

export function bindPinPad(root: ParentNode, handlers: { digit: (digit: string) => void; del: () => void }): void {
  root.querySelectorAll<HTMLButtonElement>('[data-digit]').forEach((button) => {
    button.addEventListener('click', () => handlers.digit(button.dataset.digit || ''));
  });
  root.querySelector('[data-testid="pin-del"]')?.addEventListener('click', () => handlers.del());
}

function cardHtml(entry: Entry, category: Category): string {
  const when = occurredAt(entry, category);
  return `<div class="card ${category.secret ? 'is-secret' : ''}">
    <button type="button" class="card-main" data-entry="${esc(entry.id)}">
      <span class="card-icon" style="background:${safeColor(category.color)}22">${esc(category.icon)}</span>
      <span class="card-body">
        <span class="card-title">${esc(entryTitle(entry, category))}${entry.pinned ? ' <i class="pin-mark">★</i>' : ''}</span>
        <span class="card-sub">${esc(entrySubtitle(entry, category))}${entry.authorName ? `<span class="card-who">${esc(entry.authorName)}</span>` : ''}</span>
      </span>
      <time>${esc(formatTime(when))}</time>
    </button>
    <button type="button" class="star-btn" data-pin="${esc(entry.id)}" aria-pressed="${entry.pinned ? 'true' : 'false'}" aria-label="お気に入り">${entry.pinned ? '★' : '☆'}</button>
  </div>`;
}

export function renderEntryList(container: HTMLElement, entries: Entry[], categories: Category[], empty: string): void {
  if (!entries.length) {
    container.innerHTML = `<div class="empty"><div class="empty-emoji" aria-hidden="true">🍃</div><p>${esc(empty)}</p></div>`;
    return;
  }
  const byId = new Map(categories.map((category) => [category.id, category]));
  container.innerHTML = `<div class="list">${entries
    .map((entry) => {
      const category = byId.get(entry.categoryId);
      return category ? cardHtml(entry, category) : '';
    })
    .join('')}</div>`;
  container.querySelectorAll<HTMLButtonElement>('[data-entry]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/e/${button.dataset.entry || ''}`));
  });
  container.querySelectorAll<HTMLButtonElement>('[data-pin]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.pin;
      if (id) void togglePin(id);
    });
  });
}

export function emptyBlock(emoji: string, text: string): string {
  return `<div class="empty"><div class="empty-emoji" aria-hidden="true">${esc(emoji)}</div><p>${esc(text)}</p></div>`;
}
