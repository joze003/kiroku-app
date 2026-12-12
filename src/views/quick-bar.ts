import { quickField } from '../entry-plan';
import { chevronSvg, esc, uid } from '../html';
import { nowLocalDatetime, todayISO } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app, reorderCategory, saveEntry } from '../state';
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
  const iconMode = document.documentElement.dataset.theme === 'icons';
  host.innerHTML = `<div class="quick-list">${categories.map((category) => quickListRowHtml(category, iconMode)).join('')}</div>`;

  host.querySelectorAll<HTMLFormElement>('[data-quick-row]').forEach((form) => {
    const categoryId = form.dataset.quickRow || '';
    const category = categories.find((item) => item.id === categoryId);
    if (!category) return;
    const input = form.querySelector<HTMLInputElement>('[data-quick-input]');
    const selected = form.querySelector<HTMLInputElement>('[data-quick-selected]');
    const error = form.querySelector<HTMLElement>('[data-quick-error]');
    const button = form.querySelector<HTMLButtonElement>('[data-quick-save]');
    input?.addEventListener('input', () => {
      if (error) error.textContent = '';
    });
    form.querySelectorAll<HTMLButtonElement>('[data-select-option]').forEach((choice) => {
      choice.addEventListener('click', () => {
        form.querySelectorAll('[data-select-option]').forEach((option) => option.setAttribute('aria-pressed', 'false'));
        choice.setAttribute('aria-pressed', 'true');
        if (selected) selected.value = choice.dataset.selectOption || '';
        if (error) error.textContent = '';
      });
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submit(category, input, selected, error, button);
    });
  });
  let pressTimer: number | undefined;
  let pressedRow: HTMLFormElement | null = null;
  let dragRow: HTMLFormElement | null = null;
  let dropRow: HTMLFormElement | null = null;
  let startX = 0;
  let startY = 0;

  host.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element) || event.target.closest('input, button')) return;
    const row = event.target.closest<HTMLFormElement>('[data-quick-row]');
    if (!row) return;
    pressedRow = row;
    startX = event.clientX;
    startY = event.clientY;
    row.setPointerCapture(event.pointerId);
    pressTimer = window.setTimeout(() => {
      dragRow = row;
      row.classList.add('is-dragging');
    }, 450);
  });
  host.addEventListener('pointermove', (event) => {
    if (pressedRow && !dragRow && Math.hypot(event.clientX - startX, event.clientY - startY) > 10) {
      window.clearTimeout(pressTimer);
      pressTimer = undefined;
      pressedRow = null;
      return;
    }
    if (!dragRow) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLFormElement>('[data-quick-row]') ?? null;
    dropRow?.classList.remove('is-drop-target');
    dropRow = target;
    dropRow?.classList.add('is-drop-target');
  });
  const finishReorder = () => {
    window.clearTimeout(pressTimer);
    if (dragRow && dropRow && dragRow !== dropRow) {
      const id = dragRow.dataset.quickRow;
      const targetId = dropRow.dataset.quickRow;
      if (id && targetId) void reorderCategory(id, targetId);
    }
    dragRow?.classList.remove('is-dragging');
    dropRow?.classList.remove('is-drop-target');
    pressedRow = null;
    dragRow = null;
    dropRow = null;
    pressTimer = undefined;
  };
  host.addEventListener('pointerup', finishReorder);
  host.addEventListener('pointercancel', finishReorder);

  async function submit(category: Category, input: HTMLInputElement | null, selected: HTMLInputElement | null, error: HTMLElement | null, saveButton: HTMLButtonElement | null): Promise<void> {
    const field = quickField(category);
    const values: Record<string, Value> = {};
    if (field?.type === 'select') {
      const value = selected?.value || '';
      if (!field.options?.includes(value)) {
        if (error) error.textContent = '選択肢を選んでね';
        return;
      }
      values[field.id] = value;
    } else if (field?.type === 'date') {
      const value = input?.value || '';
      if (!value) {
        if (error) error.textContent = '日付を選んでね';
        input?.focus();
        return;
      }
      values[field.id] = value;
    } else if (field?.type === 'number') {
      const raw = input?.value.trim() || '';
      if (!raw) {
        if (error) error.textContent = '書いてね';
        input?.focus();
        return;
      }
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
        if (error) error.textContent = '数字を入れてね';
        input?.focus();
        return;
      }
      values[field.id] = Number(raw);
    } else if (field) {
      const raw = input?.value.trim() || '';
      if (!raw) {
        if (error) error.textContent = '書いてね';
        input?.focus();
        return;
      }
      values[field.id] = raw;
    } else {
      if (error) error.textContent = '一覧で入力する項目を選んでね';
      return;
    }
    for (const dateField of category.fields) {
      if (dateField.type === 'date' && values[dateField.id] === undefined) {
        values[dateField.id] = dateField.withTime ? nowLocalDatetime() : todayISO();
      }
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

export function quickListRowHtml(category: Category, iconMode = false): string {
  const field = quickField(category);
  const label = field?.label || 'メモ';
  const isSelect = field?.type === 'select';
  const isDate = field?.type === 'date';
  const inputMode = field?.type === 'number' ? 'decimal' : 'text';
  const icon = iconMode
    ? `<span class="quick-list-icon" aria-hidden="true">${esc(category.icon)}</span>`
    : `<span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>`;
  const entryControl = isSelect
    ? `<div class="quick-list-options">${(field.options ?? []).map((option) => `<button type="button" class="quick-list-option" data-select-option="${esc(option)}" aria-label="${esc(option)}" title="${esc(option)}" aria-pressed="false">${esc([...option].slice(0, 2).join(''))}</button>`).join('')}<input type="hidden" data-quick-selected /></div>`
    : `<input data-quick-input="${esc(category.id)}" type="${isDate ? (field.withTime ? 'datetime-local' : 'date') : 'text'}" value="${isDate ? esc(field.withTime ? nowLocalDatetime() : todayISO()) : ''}" aria-label="${esc(label)}" ${isDate ? '' : `placeholder="${esc(label)}" inputmode="${inputMode}"`} autocomplete="off" />`;
  return `<form class="quick-list-row${isSelect ? ' has-quick-select' : ''}" data-quick-row="${esc(category.id)}">
    ${icon}
    <span class="quick-list-name">${esc([...category.name].slice(0, 6).join(''))}</span>
    ${entryControl}
    <button type="submit" class="btn tiny" data-quick-save>記す</button>
    <p class="pin-error" data-quick-error></p>
  </form>`;
}
