import { confirmDialog } from '../dialog';
import { esc, uid } from '../html';
import { nowLocalDatetime, selectChoices, todayISO } from '../model';
import { navigate } from '../router';
import { app, deleteEntry, saveEntry, takePrefill } from '../state';
import { toast } from '../toast';
import type { Category, Entry, FieldDef, Value } from '../types';

export function renderForm(root: HTMLElement, mode: { categoryId?: string; entryId?: string }): void {
  const existing = mode.entryId ? app.entries.find((entry) => entry.id === mode.entryId) : undefined;
  const categoryId = existing?.categoryId || mode.categoryId || '';
  const category = app.categories.find((item) => item.id === categoryId);
  if (!category) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const seeded = existing?.values ?? takePrefill(categoryId) ?? {};
  const initial: Record<string, Value> = { ...seeded };
  if (!existing) {
    for (const field of category.fields) {
      if (field.type === 'date' && !initial[field.id]) initial[field.id] = field.withTime ? nowLocalDatetime() : todayISO();
    }
  }
  root.innerHTML = `<form class="entry-form slip" data-testid="entry-form">
    ${existing?.authorName ? `<p class="hint" data-testid="entry-author">${esc(existing.authorName)} の記録</p>` : ''}
    ${category.fields.map((field) => fieldBlock(field, initial[field.id], selectChoices(field, app.entries.filter((entry) => entry.categoryId === category.id)))).join('')}
    <label class="checkline"><input type="checkbox" id="pin-entry" ${existing?.pinned ? 'checked' : ''}/> お気に入りにする</label>
    <div class="form-actions"><button type="submit" class="btn block" data-testid="save-entry">記す</button></div>
    ${existing ? '<button type="button" class="text-btn danger-text" data-testid="delete-entry">この記録をけす</button>' : ''}
    <p class="pin-error" data-form-error></p>
  </form>`;
  bind(root, category, existing ?? null);
}

function fieldBlock(field: FieldDef, value: Value | undefined, choices: string[]): string {
  const req = field.required ? '<i class="req">必須</i>' : '';
  const name = `<span>${esc(field.label)}${req}</span>`;
  const id = `fld-${field.id}`;
  if (field.type === 'text' && (field.id === 'memo' || field.label === 'メモ')) {
    return `<label class="field" for="${esc(id)}">${name}<textarea data-field="${esc(field.id)}" id="${esc(id)}" placeholder="${esc(field.placeholder || '')}">${esc(typeof value === 'string' ? value : '')}</textarea></label>`;
  }
  if (field.type === 'text') {
    return `<label class="field" for="${esc(id)}">${name}<input data-field="${esc(field.id)}" id="${esc(id)}" value="${esc(typeof value === 'string' ? value : '')}" placeholder="${esc(field.placeholder || '')}" autocomplete="off" /></label>`;
  }
  if (field.type === 'number') {
    const current = typeof value === 'number' ? String(value) : '';
    return `<label class="field" for="${esc(id)}">${name}<div class="stepper">
      <button type="button" data-step="-1" data-for="${esc(field.id)}" aria-label="減らす">−</button>
      <input data-field="${esc(field.id)}" id="${esc(id)}" inputmode="decimal" value="${esc(current)}" />
      <button type="button" data-step="1" data-for="${esc(field.id)}" aria-label="増やす">＋</button>
      ${field.unit ? `<span class="unit">${esc(field.unit)}</span>` : ''}
    </div></label>`;
  }
  if (field.type === 'rating') {
    const current = typeof value === 'number' ? value : 0;
    const stars = [1, 2, 3, 4, 5]
      .map(
        (n) =>
          `<button type="button" class="star ${n <= current ? 'on' : ''}" data-testid="rate-${esc(field.id)}-${n}" data-rate="${n}" data-for="${esc(field.id)}" aria-label="星${n}"></button>`,
      )
      .join('');
    return `<div class="field">${name}<div class="stars">${stars}</div><input type="hidden" data-field="${esc(field.id)}" value="${current || ''}" /></div>`;
  }
  if (field.type === 'date') {
    const current = typeof value === 'string' ? value : '';
    return `<label class="field" for="${esc(id)}">${name}<input data-field="${esc(field.id)}" id="${esc(id)}" type="${field.withTime ? 'datetime-local' : 'date'}" value="${esc(current)}" /></label>`;
  }
  if (field.type === 'select') {
    const current = typeof value === 'string' ? value : '';
    const chips = choices
      .map(
        (option) =>
          `<button type="button" class="choice" data-testid="opt-${esc(field.id)}-${esc(option)}" data-value="${esc(option)}" aria-pressed="${option === current ? 'true' : 'false'}">${esc(option)}</button>`,
      )
      .join('');
    return `<div class="field">${name}<div class="choices" data-select="${esc(field.id)}">${chips}</div></div>`;
  }
  const on = value === true;
  return `<div class="field"><button type="button" class="choice" data-field="${esc(field.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(field.label)}</button></div>`;
}

function bind(root: HTMLElement, category: Category, existing: Entry | null): void {
  root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = root.querySelector<HTMLInputElement>(`[data-field="${CSS.escape(button.dataset.for || '')}"]`);
      if (!input) return;
      const delta = Number(button.dataset.step);
      const next = Math.max(0, (Number(input.value) || 0) + delta);
      input.value = String(next);
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-rate]').forEach((button) => {
    button.addEventListener('click', () => {
      const fieldId = button.dataset.for || '';
      const picked = Number(button.dataset.rate);
      const hidden = root.querySelector<HTMLInputElement>(`input[data-field="${CSS.escape(fieldId)}"]`);
      const current = Number(hidden?.value || 0);
      const next = current === picked ? 0 : picked;
      if (hidden) hidden.value = next ? String(next) : '';
      root.querySelectorAll<HTMLButtonElement>(`[data-rate][data-for="${CSS.escape(fieldId)}"]`).forEach((star) => {
        star.classList.toggle('on', Number(star.dataset.rate) <= next);
      });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-select]').forEach((group) => {
    group.querySelectorAll<HTMLButtonElement>('.choice').forEach((choice) => {
      choice.addEventListener('click', () => {
        const on = choice.getAttribute('aria-pressed') === 'true';
        group.querySelectorAll('.choice').forEach((item) => item.setAttribute('aria-pressed', 'false'));
        if (!on) choice.setAttribute('aria-pressed', 'true');
      });
    });
  });
  root.querySelectorAll<HTMLButtonElement>('.choice[data-field]').forEach((button) => {
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-pressed') === 'true';
      button.setAttribute('aria-pressed', on ? 'false' : 'true');
    });
  });
  root.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void persist(root, category, existing);
  });
  root.querySelector('[data-testid="delete-entry"]')?.addEventListener('click', () => {
    if (!existing) return;
    void remove(existing, category.id);
  });
}

function readValues(root: HTMLElement, category: Category): Record<string, Value> {
  const values: Record<string, Value> = {};
  for (const field of category.fields) {
    if (field.type === 'select') {
      const selected = root.querySelector(`[data-select="${CSS.escape(field.id)}"] [aria-pressed="true"]`);
      const value = selected?.getAttribute('data-value') || '';
      if (value) values[field.id] = value;
      continue;
    }
    if (field.type === 'checkbox') {
      const button = root.querySelector(`[data-field="${CSS.escape(field.id)}"]`);
      if (button?.getAttribute('aria-pressed') === 'true') values[field.id] = true;
      continue;
    }
    const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${CSS.escape(field.id)}"]`);
    if (!input) continue;
    if (field.type === 'number' || field.type === 'rating') {
      if (input.value === '') continue;
      const number = Number(input.value);
      if (!Number.isFinite(number)) continue;
      if (number === 0 && !field.required) continue;
      values[field.id] = number;
      continue;
    }
    const text = input.value.trim();
    if (text) values[field.id] = text;
  }
  return values;
}

async function persist(root: HTMLElement, category: Category, existing: Entry | null): Promise<void> {
  const values = readValues(root, category);
  const missing = category.fields.find((field) => field.required && (values[field.id] === undefined || values[field.id] === ''));
  const error = root.querySelector('[data-form-error]');
  if (missing) {
    if (error) error.textContent = `${missing.label}を入れてね`;
    return;
  }
  const button = root.querySelector<HTMLButtonElement>('[data-testid="save-entry"]');
  if (button) button.disabled = true;
  const now = Date.now();
  const entry: Entry = {
    id: existing?.id ?? uid(),
    categoryId: category.id,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    pinned: root.querySelector<HTMLInputElement>('#pin-entry')?.checked ?? false,
    values,
  };
  try {
    await saveEntry(entry, false);
    toast('残したよ');
    navigate(`/c/${category.id}`);
  } catch {
    if (button) button.disabled = false;
    if (error) error.textContent = '残せなかった';
  }
}

async function remove(entry: Entry, categoryId: string): Promise<void> {
  const ok = await confirmDialog({ title: 'この記録をけす？', ok: 'けす', danger: true, okTestId: 'delete-confirm' });
  if (!ok) return;
  await deleteEntry(entry.id);
  navigate(`/c/${categoryId}`);
}
