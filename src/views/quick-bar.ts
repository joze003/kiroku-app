import { quickField } from '../entry-plan';
import { chevronSvg, esc, uid } from '../html';
import { nowLocalDatetime, todayISO } from '../model';
import { stampFor, stampTone } from '../present';
import { navigate } from '../router';
import { app, moveCategory, saveEntry } from '../state';
import type { Category, Entry, Value } from '../types';

/** 記す sits on the left for the thumb. The line and category follow it. */
export function quickEntryHtml(categories: { id: string; name: string }[], selected: string): string {
  return `<form class="quick-entry" data-testid="quick-entry">
    <div class="quick-entry-row">
      <button type="submit" class="btn" data-testid="quick-save">記す</button>
      <input data-testid="quick-input" type="text" enterkeyhint="done" autocomplete="off" />
      <label class="quick-cat">
        <select data-testid="quick-category" aria-label="カテゴリ">
          ${categories.map((category) => `<option value="${esc(category.id)}" ${category.id === selected ? 'selected' : ''}>${esc(category.name)}</option>`).join('')}
        </select>
        ${chevronSvg}
      </label>
    </div>
    <p class="pin-error" data-quick-error></p>
  </form>`;
}

export function mountQuickEntry(host: HTMLElement): void {
  const categories = app.categories;
  if (!categories.length) {
    host.replaceChildren();
    return;
  }
  host.innerHTML = `<div class="quick-list">${categories.map((category, index) => quickListRowHtml(category, index, categories.length)).join('')}</div>`;

  host.querySelectorAll<HTMLFormElement>('[data-quick-row]').forEach((form) => {
    const categoryId = form.dataset.quickRow || '';
    const category = categories.find((item) => item.id === categoryId);
    if (!category) return;
    const input = form.querySelector<HTMLInputElement>('input');
    const error = form.querySelector<HTMLElement>('[data-quick-error]');
    const button = form.querySelector<HTMLButtonElement>('[data-quick-save]');
    form.addEventListener('submit', (event) => {
    event.preventDefault();
      void submit(category, input, error, button);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-quick-move]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.quickMoveId;
      const direction = Number(button.dataset.quickMove);
      if (id && (direction === -1 || direction === 1)) void moveCategory(id, direction);
    });
  });

  async function submit(category: Category, input: HTMLInputElement | null, error: HTMLElement | null, saveButton: HTMLButtonElement | null): Promise<void> {
    if (!input) return;
    const field = quickField(category);
    const raw = input.value.trim();
    if (!raw) {
      if (error) error.textContent = '書いてね';
      input.focus();
      return;
    }
    const values: Record<string, Value> = {};
    if (field?.type === 'number') {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
        if (error) error.textContent = '数字を入れてね';
        input.focus();
        return;
      }
      values[field.id] = Number(raw);
    } else if (field) {
      values[field.id] = raw;
    } else {
      if (error) error.textContent = '一覧で入力する項目を選んでね';
      return;
    }
    for (const dateField of category.fields) {
      if (dateField.type === 'date') values[dateField.id] = dateField.withTime ? nowLocalDatetime() : todayISO();
    }
    if (saveButton) saveButton.disabled = true;
    const now = Date.now();
    const entry: Entry = {
      id: uid(),
      categoryId: category.id,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      values,
    };
    try {
      await saveEntry(entry, false);
      navigate(`/e/${entry.id}`);
    } catch {
      if (saveButton) saveButton.disabled = false;
      if (error) error.textContent = '残せなかった';
    }
  }
}

export function quickListRowHtml(category: Category, index: number, total: number): string {
  const field = quickField(category);
  const label = field?.label || 'メモ';
  const inputMode = field?.type === 'number' ? 'decimal' : 'text';
  return `<form class="quick-list-row" data-quick-row="${esc(category.id)}">
    <span class="c ${stampTone(category)}">${esc(stampFor(category))}</span>
    <span class="quick-list-name">${esc(category.name)}</span>
    <input data-quick-input="${esc(category.id)}" aria-label="${esc(label)}" placeholder="${esc(label)}" inputmode="${inputMode}" autocomplete="off" />
    <button type="button" class="icon-btn quick-move" data-quick-move="-1" data-quick-move-id="${esc(category.id)}" aria-label="${esc(category.name)}を上へ" ${index === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" class="icon-btn quick-move" data-quick-move="1" data-quick-move-id="${esc(category.id)}" aria-label="${esc(category.name)}を下へ" ${index === total - 1 ? 'disabled' : ''}>↓</button>
    <button type="submit" class="btn tiny" data-quick-save>記す</button>
    <p class="pin-error" data-quick-error></p>
  </form>`;
}
