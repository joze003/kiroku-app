import { confirmDialog } from '../dialog';
import { confirmDeleteEntry } from '../delete-entry';
import {
  clearDayOneMark,
  dayOnePayload,
  dayOneShortcutDownloadHtml,
  dayOneShortcutUrl,
  dayOneStatusHtml,
  diaryTitleField,
  isDayOneCategory,
  nextDiaryTitle,
  openDayOneShortcut,
  rememberDayOneMark,
} from '../dayone';
import { focusField } from '../entry-plan';
import { esc, uid } from '../html';
import { nowLocalDatetime, selectChoices, todayISO } from '../model';
import { navigate, setLeaveGuard } from '../router';
import { app, saveCategory, saveEntry, takePrefill } from '../state';
import { toast } from '../toast';
import type { Category, Entry, FieldDef, Value } from '../types';

/** Left thumb reaches the primary action. 記す stays left, except when Day One send takes that side. */
export function entryActionsHtml(editing: boolean, continueAfterSave = false, dayOne = false): string {
  const send = editing && dayOne && !continueAfterSave
    ? '<button type="button" class="btn ghost" data-testid="dayone-send">Day Oneに送る</button>'
    : '';
  const again = !editing || continueAfterSave
    ? '<button type="button" class="btn ghost" data-testid="save-continue">連続で記す</button>'
    : '';
  return `<div class="entry-actions"><p class="pin-error" data-form-error></p><div class="entry-actions-row">${send}<button type="submit" class="btn" data-testid="save-entry" form="entry-form">記す</button>${again}</div></div>`;
}

export function renderForm(root: HTMLElement, mode: { categoryId?: string; entryId?: string; continueAfterSave?: boolean }): void {
  const existing = mode.entryId ? app.entries.find((entry) => entry.id === mode.entryId) : undefined;
  const categoryId = existing?.categoryId || mode.categoryId || '';
  const category = app.categories.find((item) => item.id === categoryId);
  if (!category) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const categoryDraft = structuredClone(category);
  const seeded = existing?.values ?? takePrefill(categoryId) ?? {};
  const initial: Record<string, Value> = { ...seeded };
  if (!existing) {
    for (const field of category.fields) {
      if (field.type === 'date' && !initial[field.id]) initial[field.id] = field.withTime ? nowLocalDatetime() : todayISO();
    }
    if (isDayOneCategory(category)) {
      const title = diaryTitleField(category);
      if (title && (initial[title.id] === undefined || initial[title.id] === '')) initial[title.id] = nextDiaryTitle(app.entries, category);
    }
  }
  const focusId = existing ? undefined : focusField(category, initial)?.id;
  const dayOne = isDayOneCategory(category);
  root.innerHTML = `<form id="entry-form" class="entry-form record-form slip" data-testid="entry-form">
    ${existing?.authorName && existing.authorName.trim() !== 'なまえ' ? `<p class="hint" data-testid="entry-author">${esc(existing.authorName)} の記録</p>` : ''}
    ${existing && dayOne ? dayOneStatusHtml(existing.dayOneLinked === true) : ''}
    ${existing && dayOne ? dayOneShortcutDownloadHtml() : ''}
    ${categoryDraft.fields.map((field) => fieldBlock(field, initial[field.id], selectChoices(field, app.entries.filter((entry) => entry.categoryId === category.id)), focusId === field.id)).join('')}
    ${existing ? '<button type="button" class="text-btn danger-text" data-testid="delete-entry">この記録をけす</button>' : ''}
    ${entryActionsHtml(!!existing, mode.continueAfterSave, dayOne)}
  </form>`;
  bind(root, categoryDraft, existing ?? null, !!mode.continueAfterSave);
  if (!existing) focusEntry(root, categoryDraft, initial);
}

function fieldBlock(field: FieldDef, value: Value | undefined, choices: string[], focus: boolean): string {
  const req = field.required ? '<i class="req">必須</i>' : '';
  const name = `<span>${esc(field.label)}${req}</span>`;
  const id = `fld-${field.id}`;
  const auto = focus ? ' autofocus' : '';
  if (field.type === 'text') {
    return `<label class="field" for="${esc(id)}">${name}<textarea rows="1" data-auto-resize data-field="${esc(field.id)}" id="${esc(id)}" placeholder="${esc(field.placeholder || '')}" autocomplete="off"${auto}>${esc(typeof value === 'string' ? value : '')}</textarea></label>`;
  }
  if (field.type === 'number') {
    const current = typeof value === 'number' ? String(value) : '';
    return `<label class="field" for="${esc(id)}">${name}<div class="stepper">
      <button type="button" data-step="-1" data-for="${esc(field.id)}" aria-label="減らす">−</button>
      <input data-field="${esc(field.id)}" id="${esc(id)}" inputmode="decimal" value="${esc(current)}"${auto} />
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
  if (field.type === 'date' || field.type === 'deadline') {
    const current = typeof value === 'string' ? value : '';
    return `<label class="field" for="${esc(id)}">${name}<input data-field="${esc(field.id)}" id="${esc(id)}" type="${field.type === 'date' && field.withTime ? 'datetime-local' : 'date'}" value="${esc(current)}" /></label>`;
  }
  if (field.type === 'select' || field.type === 'select-add') {
    const current = Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : [];
    const chips = choices
      .map(
        (option) =>
          `<button type="button" class="choice" data-testid="opt-${esc(field.id)}-${esc(option)}" data-value="${esc(option)}" aria-pressed="${current.includes(option) ? 'true' : 'false'}">${esc(option)}</button>`,
      )
      .join('');
    if (field.type === 'select-add') {
      return `<div class="field select-add-row">${name}<div class="select-add-field"><div class="choices" data-select="${esc(field.id)}">${chips}</div><div class="select-add-controls"><input type="text" data-select-add-input="${esc(field.id)}" maxlength="40" placeholder="選択肢を追加" aria-label="${esc(field.label)}に選択肢を追加" autocomplete="off" /><button type="button" class="btn tiny" data-add-select-option="${esc(field.id)}">追加</button></div></div></div>`;
    }
    return `<div class="field">${name}<div class="choices" data-select="${esc(field.id)}">${chips}</div></div>`;
  }
  const on = value === true;
  return `<div class="field"><button type="button" class="choice" data-field="${esc(field.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(field.label)}</button></div>`;
}

function focusEntry(root: HTMLElement, category: Category, values: Record<string, Value>): void {
  const field = focusField(category, values);
  if (!field) return;
  const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#fld-${CSS.escape(field.id)}`);
  input?.focus();
}

function surface(root: HTMLElement): ParentNode {
  return root.closest('.screen') ?? root;
}

function bind(root: HTMLElement, category: Category, existing: Entry | null, continueAfterSave: boolean): void {
  let currentEntry = existing;
  let optionsChanged = false;
  let ignoreDirty = false;
  const snapshot = () => JSON.stringify(readValues(root, category));
  let baseline = snapshot();
  const pendingDraft = () => [...root.querySelectorAll<HTMLInputElement>('[data-select-add-input]')].some((input) => input.value.trim().length > 0);
  const dirty = () => !ignoreDirty && (optionsChanged || pendingDraft() || snapshot() !== baseline);
  setLeaveGuard(async () => {
    if (!dirty()) return true;
    return confirmDialog({
      title: '変更を破棄する？',
      body: 'まだ残していない内容があるよ',
      ok: '破棄する',
      cancel: '編集にもどる',
      danger: true,
    });
  }, dirty);
  root.querySelectorAll<HTMLTextAreaElement>('[data-auto-resize]').forEach((textarea) => {
    const resize = () => {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    };
    textarea.addEventListener('input', resize);
    resize();
  });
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
        choice.setAttribute('aria-pressed', on ? 'false' : 'true');
      });
    });
    const addSelectOption = (fieldId: string) => {
      const field = category.fields.find((item) => item.id === fieldId);
      const input = root.querySelector<HTMLInputElement>(`[data-select-add-input="${CSS.escape(fieldId)}"]`);
      const group = root.querySelector<HTMLElement>(`[data-select="${CSS.escape(fieldId)}"]`);
      const error = surface(root).querySelector<HTMLElement>('[data-form-error]');
      const value = input?.value.trim().slice(0, 40) ?? '';
      if (!field || field.type !== 'select-add' || !group || !value) return;
      let choice = [...group.querySelectorAll<HTMLButtonElement>('.choice')].find((item) => item.dataset.value === value);
      if (!choice) {
        const options = field.options ?? [];
        if (options.length >= 24) {
          if (error) error.textContent = '選択肢は24個までだよ';
          return;
        }
        field.options = [...options, value];
        optionsChanged = true;
        choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'choice';
        choice.dataset.value = value;
        choice.dataset.testid = `opt-${field.id}-${value}`;
        choice.textContent = value;
        group.append(choice);
        choice.addEventListener('click', () => {
          const on = choice?.getAttribute('aria-pressed') === 'true';
          choice?.setAttribute('aria-pressed', on ? 'false' : 'true');
        });
      }
      choice.setAttribute('aria-pressed', 'true');
      if (input) input.value = '';
      if (error) error.textContent = '';
    };
    root.querySelectorAll<HTMLButtonElement>('[data-add-select-option]').forEach((button) => {
      button.addEventListener('click', () => addSelectOption(button.dataset.addSelectOption || ''));
    });
    root.querySelectorAll<HTMLInputElement>('[data-select-add-input]').forEach((input) => {
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        addSelectOption(input.dataset.selectAddInput || '');
      });
    });
  });
  root.querySelectorAll<HTMLButtonElement>('.choice[data-field]').forEach((button) => {
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-pressed') === 'true';
      button.setAttribute('aria-pressed', on ? 'false' : 'true');
    });
  });
  const markSaved = (mode: 'close' | 'again') => {
    if (mode === 'close') ignoreDirty = true;
    else {
      optionsChanged = false;
      baseline = snapshot();
    }
  };
  root.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void persist(root, category, currentEntry, 'close', () => optionsChanged, undefined, markSaved);
  });
  root.querySelector('[data-testid="save-continue"]')?.addEventListener('click', () => {
    focusRequiredEntry(root, category);
    void persist(root, category, currentEntry, 'again', () => optionsChanged, continueAfterSave ? () => { currentEntry = null; } : undefined, markSaved);
  });
  root.querySelector('[data-testid="delete-entry"]')?.addEventListener('click', () => {
    if (!currentEntry) return;
    void remove(currentEntry, category.id, () => {
      ignoreDirty = true;
    });
  });
  root.querySelector('[data-testid="dayone-send"]')?.addEventListener('click', () => {
    if (!currentEntry) return;
    const built = entryFromForm(root, category, currentEntry, true);
    if (!built) return;
    const payload = dayOnePayload(built, category);
    const error = surface(root).querySelector<HTMLElement>('[data-form-error]');
    if (!payload) {
      if (error) error.textContent = '日時を入れてから送ってね';
      return;
    }
    ignoreDirty = true;
    rememberDayOneMark(built);
    if (optionsChanged) void saveCategory(category);
    void saveEntry(built).then(
      () => clearDayOneMark(built.id),
      (saveError: unknown) => {
        console.error(saveError);
        toast('連携済みにできなかった');
      },
    );
    openDayOneShortcut(dayOneShortcutUrl(payload));
  });
  root.querySelector('[data-testid="dayone-unlink"]')?.addEventListener('click', () => {
    if (!currentEntry) return;
    const built = entryFromForm(root, category, currentEntry, false);
    if (!built) return;
    ignoreDirty = true;
    const buttons = [...surface(root).querySelectorAll<HTMLButtonElement>('.entry-actions button, [data-testid="dayone-unlink"]')];
    for (const button of buttons) button.disabled = true;
    if (optionsChanged) void saveCategory(category);
    void saveEntry(built)
      .then(() => toast('未連携に戻したよ'))
      .catch(() => {
        for (const button of buttons) button.disabled = false;
        const error = surface(root).querySelector<HTMLElement>('[data-form-error]');
        if (error) error.textContent = '戻せなかった';
      });
  });
  const actions = root.querySelector<HTMLElement>('.entry-actions');
  const screen = root.closest('.screen');
  const tabbar = screen?.querySelector('.tabbar');
  if (actions && screen && tabbar) screen.insertBefore(actions, tabbar);
}

function focusRequiredEntry(root: HTMLElement, category: Category): void {
  const field = category.fields.find((item) => item.required);
  if (!field) {
    focusEntry(root, category, readValues(root, category));
    return;
  }
  const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#fld-${CSS.escape(field.id)}`);
  if (input) {
    input.focus({ preventScroll: true });
    return;
  }
  root.querySelector<HTMLButtonElement>(`[data-select="${CSS.escape(field.id)}"] .choice`)?.focus({ preventScroll: true });
}

function readValues(root: HTMLElement, category: Category): Record<string, Value> {
  const values: Record<string, Value> = {};
  for (const field of category.fields) {
    if (field.type === 'select' || field.type === 'select-add') {
      const selected = [...root.querySelectorAll<HTMLButtonElement>(`[data-select="${CSS.escape(field.id)}"] [aria-pressed="true"]`)]
        .map((item) => item.dataset.value || '')
        .filter(Boolean);
      if (selected.length) values[field.id] = selected;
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

function entryFromForm(root: HTMLElement, category: Category, existing: Entry | null, dayOneLinked: boolean | undefined): Entry | null {
  root.querySelectorAll<HTMLInputElement>('[data-select-add-input]').forEach((input) => {
    if (input.value.trim()) root.querySelector<HTMLButtonElement>(`[data-add-select-option="${CSS.escape(input.dataset.selectAddInput || '')}"]`)?.click();
  });
  const values = readValues(root, category);
  const missing = category.fields.find((field) => {
    const value = values[field.id];
    return field.required && (value === undefined || value === '' || (Array.isArray(value) && value.length === 0));
  });
  const error = surface(root).querySelector('[data-form-error]');
  if (missing) {
    if (error) error.textContent = `${missing.label}を入れてね`;
    const input = root.querySelector<HTMLElement>(`#fld-${CSS.escape(missing.id)}`);
    input?.focus({ preventScroll: true });
    return null;
  }
  if (error) error.textContent = '';
  const now = Date.now();
  return {
    id: existing?.id ?? uid(),
    categoryId: category.id,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    pinned: existing?.pinned ?? false,
    completed: existing?.completed,
    dayOneLinked: dayOneLinked === undefined ? existing?.dayOneLinked : dayOneLinked,
    values,
  };
}

async function persist(root: HTMLElement, category: Category, existing: Entry | null, mode: 'close' | 'again', optionsChanged: () => boolean, onContinueSaved?: () => void, onSaved?: (mode: 'close' | 'again') => void): Promise<void> {
  const entry = entryFromForm(root, category, existing, undefined);
  if (!entry) return;
  const error = surface(root).querySelector('[data-form-error]');
  const buttons = [...surface(root).querySelectorAll<HTMLButtonElement>('.entry-actions button')];
  for (const button of buttons) button.disabled = true;
  try {
    if (optionsChanged()) await saveCategory(category);
    await saveEntry(entry, false);
    toast('残したよ');
    if (mode === 'close') {
      onSaved?.('close');
      navigate(`/c/${category.id}`);
    } else {
      onContinueSaved?.();
      resetForNext(root, category);
      onSaved?.('again');
    }
  } catch {
    for (const button of buttons) button.disabled = false;
    if (error) error.textContent = '残せなかった';
  }
}

function resetForNext(root: HTMLElement, category: Category): void {
  const error = surface(root).querySelector('[data-form-error]');
  if (error) error.textContent = '';
  for (const button of surface(root).querySelectorAll<HTMLButtonElement>('.entry-actions button')) button.disabled = false;
  const now = new Date();
  const values: Record<string, Value> = {};
  for (const field of category.fields) {
    if (field.type === 'select' || field.type === 'select-add') {
      root.querySelectorAll(`[data-select="${CSS.escape(field.id)}"] .choice`).forEach((item) => item.setAttribute('aria-pressed', 'false'));
      const addInput = root.querySelector<HTMLInputElement>(`[data-select-add-input="${CSS.escape(field.id)}"]`);
      if (addInput) addInput.value = '';
      continue;
    }
    if (field.type === 'checkbox') {
      root.querySelector(`[data-field="${CSS.escape(field.id)}"]`)?.setAttribute('aria-pressed', 'false');
      continue;
    }
    if (field.type === 'rating') {
      const hidden = root.querySelector<HTMLInputElement>(`input[data-field="${CSS.escape(field.id)}"]`);
      if (hidden) hidden.value = '';
      root.querySelectorAll(`[data-rate][data-for="${CSS.escape(field.id)}"]`).forEach((star) => star.classList.remove('on'));
      continue;
    }
    const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#fld-${CSS.escape(field.id)}`);
    if (!input) continue;
    if (field.type === 'date') {
      const fresh = field.withTime ? nowLocalDatetime(now) : todayISO(now);
      input.value = fresh;
      values[field.id] = fresh;
      continue;
    }
    if (isDayOneCategory(category) && diaryTitleField(category)?.id === field.id) {
      const fresh = nextDiaryTitle(app.entries, category);
      input.value = fresh;
      values[field.id] = fresh;
      if (input instanceof HTMLTextAreaElement) {
        input.style.height = 'auto';
        input.style.height = `${input.scrollHeight}px`;
      }
      continue;
    }
    input.value = '';
    if (input instanceof HTMLTextAreaElement) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    }
  }
  focusEntry(root, category, values);
}

async function remove(entry: Entry, categoryId: string, markClean: () => void): Promise<void> {
  if (!(await confirmDeleteEntry(entry))) return;
  markClean();
  navigate(`/c/${categoryId}`);
}
