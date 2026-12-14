import { quickField } from '../entry-plan';
import { chevronSvg, esc, uid } from '../html';
import { nowLocalDatetime, todayISO } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app, reorderCategory, saveCategory, saveEntry } from '../state';
import { toast } from '../toast';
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

  let suppressBrowseClick = false;
  host.querySelectorAll<HTMLFormElement>('[data-quick-row]').forEach((form) => {
    const categoryId = form.dataset.quickRow || '';
    const category = categories.find((item) => item.id === categoryId);
    if (!category) return;
    const input = form.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-quick-input]');
    const selected = form.querySelector<HTMLInputElement>('[data-quick-selected]');
    const error = form.querySelector<HTMLElement>('[data-quick-error]');
    const button = form.querySelector<HTMLButtonElement>('[data-quick-save]');
    form.querySelectorAll<HTMLTextAreaElement>('[data-auto-resize]').forEach((textarea) => {
      const resize = () => {
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
      };
      textarea.addEventListener('input', resize);
      resize();
    });
    input?.addEventListener('input', () => {
      if (error) error.textContent = '';
    });
    form.querySelectorAll<HTMLButtonElement>('[data-select-option]').forEach((choice) => {
      choice.addEventListener('click', () => {
        const on = choice.getAttribute('aria-pressed') === 'true';
        choice.setAttribute('aria-pressed', on ? 'false' : 'true');
        const values = [...form.querySelectorAll<HTMLButtonElement>('[data-select-option][aria-pressed="true"]')]
          .map((option) => option.dataset.selectOption || '');
        if (selected) selected.value = JSON.stringify(values);
        if (error) error.textContent = '';
      });
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submit(category, input, selected, error, button);
    });
    form.querySelector<HTMLElement>('[data-browse-category]')?.addEventListener('click', (event) => {
      if (suppressBrowseClick) {
        event.preventDefault();
        suppressBrowseClick = false;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      navigate(`/c/${category.id}`);
    });
    form.querySelector<HTMLElement>('[data-browse-category]')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      navigate(`/c/${category.id}`);
    });
  });
  let pressTimer: number | undefined;
  let pressedRow: HTMLFormElement | null = null;
  let dragRow: HTMLFormElement | null = null;
  let dropRow: HTMLFormElement | null = null;
  let startX = 0;
  let startY = 0;
  let pressedBrowseCategory: HTMLElement | null = null;

  host.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element) || event.target.closest('input, button')) return;
    const row = event.target.closest<HTMLFormElement>('[data-quick-row]');
    if (!row) return;
    pressedBrowseCategory = event.target.closest<HTMLElement>('[data-browse-category]');
    pressedRow = row;
    startX = event.clientX;
    startY = event.clientY;
    if (!pressedBrowseCategory) row.setPointerCapture(event.pointerId);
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
      pressedBrowseCategory = null;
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
    if (dragRow) {
      suppressBrowseClick = true;
      window.setTimeout(() => {
        suppressBrowseClick = false;
      }, 500);
    }
    if (dragRow && dropRow && dragRow !== dropRow) {
      const id = dragRow.dataset.quickRow;
      const targetId = dropRow.dataset.quickRow;
      if (id && targetId) void reorderCategory(id, targetId);
    }
    dragRow?.classList.remove('is-dragging');
    dropRow?.classList.remove('is-drop-target');
    pressedRow = null;
    pressedBrowseCategory = null;
    dragRow = null;
    dropRow = null;
    pressTimer = undefined;
  };
  host.addEventListener('pointerup', finishReorder);
  host.addEventListener('pointercancel', finishReorder);

  async function submit(category: Category, input: HTMLInputElement | HTMLTextAreaElement | null, selected: HTMLInputElement | null, error: HTMLElement | null, saveButton: HTMLButtonElement | null): Promise<void> {
    const field = quickField(category);
    const values: Record<string, Value> = {};
    if (field?.type === 'select') {
      const selections = parseSelectedValues(selected?.value || '[]');
      if (!selections.length) {
        if (error) error.textContent = '選択肢を選んでね';
        return;
      }
      values[field.id] = selections;
    } else if (field?.type === 'select-add') {
      const raw = input?.value.trim().slice(0, 40) || '';
      const selections = parseSelectedValues(selected?.value || '[]');
      if (!raw && !selections.length) {
        if (error) error.textContent = '選択肢を選ぶか入力してね';
        input?.focus();
        return;
      }
      if (raw && !field.options?.includes(raw)) {
        if ((field.options?.length ?? 0) >= 24) {
          if (error) error.textContent = '選択肢は24個までだよ';
          return;
        }
        const categoryDraft = structuredClone(category);
        const fieldDraft = categoryDraft.fields.find((item) => item.id === field.id);
        if (!fieldDraft) {
          if (error) error.textContent = '項目が見つからないよ';
          return;
        }
        fieldDraft.options = [...(fieldDraft.options ?? []), raw];
        if (saveButton) saveButton.disabled = true;
        try {
          await saveCategory(categoryDraft);
        } catch {
          if (saveButton) saveButton.disabled = false;
          if (error) error.textContent = '選択肢を残せなかった';
          return;
        }
      }
      if (raw && !selections.includes(raw)) selections.push(raw);
      values[field.id] = selections;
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
      toast('記したよ。追加で記すならこの画面で追加してね。');
      navigate(`/e/${entry.id}/add`);
    } catch {
      if (saveButton) saveButton.disabled = false;
      if (error) error.textContent = '残せなかった';
    }
  }
}

export function quickListRowHtml(category: Category, iconMode = false): string {
  const field = quickField(category);
  const label = field?.label || 'メモ';
  const isSelect = field?.type === 'select' || field?.type === 'select-add';
  const isSelectAdd = field?.type === 'select-add';
  const isDate = field?.type === 'date';
  const isText = field?.type === 'text';
  const inputMode = field?.type === 'number' ? 'decimal' : 'text';
  const icon = iconMode
    ? `<span class="quick-list-icon" aria-hidden="true">${esc(category.icon)}</span>`
    : `<span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>`;
  const entryControl = isSelect
    ? `<div class="quick-list-options">${(field.options ?? []).map((option) => `<button type="button" class="quick-list-option" data-select-option="${esc(option)}" aria-label="${esc(option)}" title="${esc(option)}" aria-pressed="false">${esc([...option].slice(0, 2).join(''))}</button>`).join('')}${isSelectAdd ? `<input class="quick-list-add" data-quick-input="${esc(category.id)}" type="text" maxlength="40" placeholder="追加…" aria-label="${esc(label)}を追加" autocomplete="off" />` : ''}<input type="hidden" data-quick-selected /></div>`
    : isText
      ? `<textarea rows="1" data-auto-resize data-quick-input="${esc(category.id)}" aria-label="${esc(label)}" placeholder="${esc(label)}" autocomplete="off"></textarea>`
      : `<input data-quick-input="${esc(category.id)}" type="${isDate ? (field.withTime ? 'datetime-local' : 'date') : 'text'}" value="${isDate ? esc(field.withTime ? nowLocalDatetime() : todayISO()) : ''}" aria-label="${esc(label)}" ${isDate ? '' : `placeholder="${esc(label)}" inputmode="${inputMode}"`} autocomplete="off" />`;
  return `<form class="quick-list-row${isSelect ? ' has-quick-select' : ''}" data-quick-row="${esc(category.id)}">
    ${icon}
    <span class="quick-list-name" data-browse-category="${esc(category.id)}" role="link" tabindex="0" aria-label="${esc(category.name)}を見る">${esc([...category.name].slice(0, 6).join(''))}</span>
    ${entryControl}
    <button type="submit" class="btn tiny" data-quick-save>記す</button>
    <p class="pin-error" data-quick-error></p>
  </form>`;
}

function parseSelectedValues(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    if (value) return [value];
  }
  return [];
}
