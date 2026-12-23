import { confirmDialog } from '../dialog';
import { quickField } from '../entry-plan';
import { chevronSvg, esc, uid } from '../html';
import { COLORS, ICON_OPTIONS, isSharedCategory, normalizeStamp } from '../model';
import { DEFAULT_NOTIFY, normalizeNotify } from '../notify';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate, setLeaveGuard } from '../router';
import { app, deleteCategory, moveCategory, saveCategory } from '../state';
import { toast } from '../toast';
import type { Category, FieldDef, FieldType } from '../types';
import { categoryNotifyHtml, readCategoryNotify } from './category-notify';

const TYPES: { id: FieldType; label: string }[] = [
  { id: 'text', label: 'テキスト' },
  { id: 'number', label: '数字' },
  { id: 'rating', label: '評価' },
  { id: 'date', label: '日付' },
  { id: 'deadline', label: '期限' },
  { id: 'select', label: '選択' },
  { id: 'select-add', label: '選択（追加あり）' },
  { id: 'checkbox', label: 'チェック' },
];

const OPTION_LIMIT = 24;

export const CATEGORIES_TITLE = 'カテゴリ編集';

export function categoryLineHtml(category: Category, index: number, total: number): string {
  return `<div class="cat-line">
        <button type="button" class="card-main" data-id="${esc(category.id)}" data-edit="${esc(category.id)}" aria-label="${esc(category.name)}を編集">
          <span class="t"></span>
          <span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>
          <span class="ti">${esc(category.name)}<span class="me">${category.secret ? 'シークレット' : `${category.fields.length}項目`} · ${isSharedCategory(category) ? '共有' : '自分だけ'}</span></span>
          <span class="chev" aria-hidden="true">›</span>
        </button>
        <button type="button" class="icon-btn" data-move="-1" data-id="${esc(category.id)}" aria-label="上へ" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="icon-btn" data-move="1" data-id="${esc(category.id)}" aria-label="下へ" ${index === total - 1 ? 'disabled' : ''}>↓</button>
      </div>`;
}

export function fieldTypeBadge(field: Pick<FieldDef, 'type' | 'unit'>): string {
  const label = TYPES.find((type) => type.id === field.type)?.label ?? 'テキスト';
  const unit = field.type === 'number' ? field.unit?.trim().slice(0, 8) : '';
  return unit ? `${label}（${unit}）` : label;
}

/** Append one trimmed option. Empty and duplicate values are left unchanged. */
export function appendOption(options: readonly string[], raw: string): string[] | null {
  const trimmed = raw.trim().slice(0, 40);
  if (!trimmed || options.includes(trimmed) || options.length >= OPTION_LIMIT) return null;
  return [...options, trimmed];
}

export function removeOption(options: readonly string[], index: number): string[] {
  if (index < 0 || index >= options.length) return [...options];
  return options.filter((_, optionIndex) => optionIndex !== index);
}

export function moveOption(options: readonly string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (index < 0 || target < 0 || target >= options.length) return [...options];
  const next = [...options];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function renderCategories(root: HTMLElement): void {
  const rows = [...app.categories].sort((a, b) => a.sort - b.sort);
  root.innerHTML = `<div class="list">${rows.map((category, index) => categoryLineHtml(category, index, rows.length)).join('')}</div>
  <div class="category-add-bar"><button type="button" class="btn block" data-testid="add-category">カテゴリを追加</button></div>`;
  root.querySelector('[data-testid="add-category"]')?.addEventListener('click', () => navigate('/categories/new'));
  root.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/categories/${button.dataset.edit || ''}`));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const id = button.dataset.id;
      const direction = Number(button.dataset.move);
      if (id && (direction === -1 || direction === 1)) void moveCategory(id, direction);
    });
  });
}

export function renderCategoryEdit(root: HTMLElement, id: string): void {
  const existing = id === 'new' ? null : app.categories.find((category) => category.id === id);
  if (id !== 'new' && !existing) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const draft: Category = existing
    ? {
        ...structuredClone(existing),
        sharing: isSharedCategory(existing) ? 'shared' : 'private',
        notify: existing.secret ? undefined : (normalizeNotify(existing.notify) ?? { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_NOTIFY.deadlineDays] }),
      }
    : {
        id: uid(),
        name: '',
        icon: '📝',
        color: COLORS[3] || '#81B29A',
        secret: false,
        sort: Math.max(0, ...app.categories.map((category) => category.sort)) + 10,
        fields: [{ id: fieldId(), label: 'メモ', type: 'text', quick: true }],
        sharing: 'shared',
        notify: { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_NOTIFY.deadlineDays] },
      };
  if (!/^#[0-9a-fA-F]{6}$/.test(draft.color)) draft.color = COLORS[3] || '#81B29A';
  if (!draft.fields.some((field) => field.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(field.type))) {
    const fallback = quickField(draft) ?? draft.fields.find((field) => ['text', 'number', 'select', 'select-add', 'date'].includes(field.type));
    if (fallback) fallback.quick = true;
  }
  const expanded = new Set<string>();
  const paint = (focus?: { id: string; target: 'label' | 'option' }) => {
    root.innerHTML = editorHtml(draft, !!existing, expanded);
    bind();
    if (!focus) return;
    const card = root.querySelector<HTMLElement>(cardSelector(focus.id));
    const input = card?.querySelector<HTMLInputElement>(focus.target === 'label' ? '[data-label]' : '[data-option-draft]');
    card?.scrollIntoView({ block: 'center' });
    input?.focus();
  };
  const read = () => {
    draft.name = root.querySelector<HTMLInputElement>('#cat-name')?.value.trim() ?? draft.name;
    draft.stamp = normalizeStamp(root.querySelector<HTMLInputElement>('[data-stamp]')?.value);
    draft.color = root.querySelector<HTMLButtonElement>('[data-color][aria-pressed="true"]')?.dataset.color ?? draft.color;
    draft.secret = root.querySelector<HTMLInputElement>('#cat-secret')?.checked ?? draft.secret;
    draft.history = root.querySelector<HTMLInputElement>('#cat-history')?.checked || undefined;
    draft.sharing = root.querySelector<HTMLInputElement>('#cat-share')?.checked ? 'private' : 'shared';
    draft.notify = readCategoryNotify(root, draft.notify, draft.secret);
    const previous = new Map(draft.fields.map((field) => [field.id, field]));
    const next: FieldDef[] = [];
    root.querySelectorAll<HTMLElement>('.field-card[data-fid]').forEach((row) => {
      next.push(readField(row, previous.get(row.dataset.fid || '')));
    });
    let seenQuick = false;
    for (const field of next) {
      if (!['text', 'number', 'select', 'select-add', 'date'].includes(field.type) || !field.quick) continue;
      if (seenQuick) field.quick = false;
      seenQuick = true;
    }
    draft.fields = next;
  };
  const bind = () => {
    root.querySelectorAll<HTMLButtonElement>('[data-icon]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        draft.icon = button.dataset.icon || '📝';
        paint();
      });
    });
    const stampInput = root.querySelector<HTMLInputElement>('[data-stamp]');
    const updateStamp = (isComposing = false) => {
      const chars = [...stampInput!.value.trim()];
      if (!isComposing && chars.length > 1) stampInput!.value = chars[0] ?? '';
      const stamp = normalizeStamp(stampInput!.value);
      draft.stamp = stamp;
      const preview = root.querySelector<HTMLElement>('.stamp-preview');
      if (preview) preview.textContent = stamp || stampFor(draft, true);
    };
    stampInput?.addEventListener('input', (event) => updateStamp(event instanceof InputEvent && event.isComposing));
    stampInput?.addEventListener('compositionend', () => updateStamp());
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        draft.color = button.dataset.color || draft.color;
        paint();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-field-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.closest<HTMLElement>('.field-card')?.dataset.fid;
        if (!id) return;
        read();
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        paint();
      });
    });
    root.querySelectorAll<HTMLSelectElement>('[data-type]').forEach((select) => {
      select.addEventListener('change', () => {
        const id = select.closest<HTMLElement>('.field-card')?.dataset.fid;
        read();
        if (id) expanded.add(id);
        paint();
      });
    });
    root.querySelectorAll<HTMLInputElement>('[data-quick]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        read();
        const selectedId = checkbox.closest<HTMLElement>('.field-card')?.dataset.fid;
        for (const field of draft.fields) field.quick = checkbox.checked && field.id === selectedId;
        paint();
      });
    });
    root.querySelector('[data-testid="add-field"]')?.addEventListener('click', () => {
      read();
      const id = fieldId();
      draft.fields.push({ id, label: '', type: 'text' });
      expanded.add(id);
      paint({ id, target: 'label' });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-add-option]').forEach((button) => {
      button.addEventListener('click', () => {
        addOption(button.closest<HTMLElement>('.field-card'));
      });
    });
    root.querySelectorAll<HTMLInputElement>('[data-option-draft]').forEach((input) => {
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        addOption(input.closest<HTMLElement>('.field-card'));
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-remove-option]').forEach((button) => {
      button.addEventListener('click', () => {
        const card = button.closest<HTMLElement>('.field-card');
        const id = card?.dataset.fid;
        const index = Number(button.dataset.removeOption);
        if (!id || !Number.isInteger(index)) return;
        read();
        const field = draft.fields.find((item) => item.id === id);
        if (!field?.options) return;
        field.options = removeOption(field.options, index);
        expanded.add(id);
        paint({ id, target: 'option' });
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-move-option]').forEach((button) => {
      button.addEventListener('click', () => {
        const card = button.closest<HTMLElement>('.field-card');
        const id = card?.dataset.fid;
        const index = Number(button.dataset.moveOption);
        const direction = Number(button.dataset.direction);
        if (!id || !Number.isInteger(index) || (direction !== -1 && direction !== 1)) return;
        read();
        const field = draft.fields.find((item) => item.id === id);
        if (!field?.options) return;
        field.options = moveOption(field.options, index, direction);
        expanded.add(id);
        paint();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-remove-field]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        const id = button.dataset.removeField;
        draft.fields = draft.fields.filter((field) => field.id !== id);
        if (id) expanded.delete(id);
        if (!draft.fields.length) {
          const replacement = fieldId();
          draft.fields.push({ id: replacement, label: 'メモ', type: 'text' });
          expanded.add(replacement);
        }
        paint();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-field-move]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        read();
        const index = draft.fields.findIndex((field) => field.id === button.dataset.fid);
        const direction = Number(button.dataset.fieldMove);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= draft.fields.length) return;
        const swap = draft.fields[index]!;
        draft.fields[index] = draft.fields[target]!;
        draft.fields[target] = swap;
        paint();
      });
    });
    root.querySelector('[data-testid="save-category"]')?.addEventListener('click', () => {
      void persist();
    });
    root.querySelector('[data-testid="cancel-category"]')?.addEventListener('click', () => {
      navigate('/categories');
    });
    root.querySelector('[data-testid="delete-category"]')?.addEventListener('click', () => {
      void remove();
    });
    root.querySelector<HTMLInputElement>('#cat-secret')?.addEventListener('change', () => {
      read();
      if (draft.secret) draft.notify = undefined;
      else if (!draft.notify) draft.notify = { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_NOTIFY.deadlineDays] };
      paint();
    });
    root.querySelector<HTMLInputElement>('#cat-notify')?.addEventListener('change', () => {
      read();
      paint();
    });
    root.querySelector<HTMLInputElement>('#cat-notify-deadline')?.addEventListener('change', () => {
      read();
      paint();
    });
    root.querySelector<HTMLInputElement>('#cat-notify-daily')?.addEventListener('change', () => {
      read();
      paint();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-deadline-day]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        const day = Number(button.dataset.deadlineDay);
        const current = draft.notify ?? { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_NOTIFY.deadlineDays] };
        const selected = new Set(current.deadlineDays);
        if (selected.has(day)) selected.delete(day);
        else selected.add(day);
        current.deadlineDays = selected.size ? [...selected].sort((a, b) => a - b) : [day];
        draft.notify = current;
        paint();
      });
    });
  };
  const addOption = (card: HTMLElement | null) => {
    const id = card?.dataset.fid;
    const raw = card?.querySelector<HTMLInputElement>('[data-option-draft]')?.value ?? '';
    if (!id) return;
    read();
    const field = draft.fields.find((item) => item.id === id);
    if (!field || (field.type !== 'select' && field.type !== 'select-add')) return;
    const next = appendOption(field.options ?? [], raw);
    if (!next) return;
    field.options = next;
    expanded.add(id);
    paint({ id, target: 'option' });
  };
  const persist = async () => {
    read();
    const error = root.querySelector('[data-form-error]');
    if (!draft.name) {
      if (error) error.textContent = '名前を入れてね';
      return;
    }
    draft.fields = draft.fields.filter((field) => field.label);
    if (!draft.fields.length) {
      if (error) error.textContent = '項目をひとつは残してね';
      return;
    }
    if (draft.fields.filter((field) => field.quick && ['text', 'number', 'select', 'select-add', 'date'].includes(field.type)).length !== 1) {
      if (error) error.textContent = '一覧で入力する項目をひとつ選んでね';
      return;
    }
    if (draft.fields.some((field) => ['select', 'select-add'].includes(field.type) && !field.options?.length)) {
      if (error) error.textContent = '選択の項目には選択肢が必要だよ';
      return;
    }
    if (existing) {
      const wasShared = isSharedCategory(existing);
      const nowShared = draft.sharing !== 'private';
      if (nowShared && !wasShared) {
        const ok = await confirmDialog({
          title: 'このカテゴリを共有する？',
          body: '記録は合言葉で暗号化されて、相手の端末に届くよ。同期をまだオンにしていなくても、オンにしたときに送るよ。',
          ok: '共有する',
        });
        if (!ok) return;
      }
      if (!nowShared && wasShared) {
        const ok = await confirmDialog({
          title: '自分だけにもどす？',
          body: 'この端末には残るよ。相手の画面からは、このカテゴリが消える。',
          ok: '自分だけにする',
        });
        if (!ok) return;
      }
    }
    try {
      draft.stamp = normalizeStamp(draft.stamp);
      await saveCategory({ ...draft, notify: draft.secret ? undefined : draft.notify, fields: draft.fields.map(persistableField) });
      toast('残したよ');
      ignoreDirty = true;
      navigate('/categories');
    } catch {
      if (error) error.textContent = '残せなかった';
    }
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: 'このカテゴリをけす？',
      body: '中の記録も全部消えるよ。',
      ok: 'けす',
      danger: true,
      okTestId: 'delete-category-confirm',
    });
    if (!ok) return;
    await deleteCategory(draft.id);
    ignoreDirty = true;
    navigate('/categories');
  };
  let ignoreDirty = false;
  let baseline = '';
  const fingerprint = () =>
    JSON.stringify({
      name: draft.name,
      icon: draft.icon,
      stamp: draft.stamp ?? '',
      color: draft.color,
      secret: draft.secret,
      history: !!draft.history,
      sharing: draft.sharing === 'private' ? 'private' : 'shared',
      notify: draft.secret ? null : (draft.notify ?? null),
      fields: draft.fields.map(persistableField),
    });
  const dirty = () => {
    if (ignoreDirty) return false;
    if ([...root.querySelectorAll<HTMLInputElement>('[data-option-draft]')].some((input) => input.value.trim().length > 0)) return true;
    read();
    return fingerprint() !== baseline;
  };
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
  paint();
  read();
  baseline = fingerprint();
}

function fieldId(): string {
  return `f_${uid().replace(/-/g, '').slice(0, 10)}`;
}

function cardSelector(id: string): string {
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
  return `.field-card[data-fid="${escaped}"]`;
}

function readField(row: HTMLElement, old: FieldDef | undefined): FieldDef {
  const typeSelect = row.querySelector<HTMLSelectElement>('[data-type]');
  const type = (typeSelect?.value || old?.type || 'text') as FieldType;
  const labelInput = row.querySelector<HTMLInputElement>('[data-label]');
  const label = labelInput ? labelInput.value.trim() : (old?.label ?? '');
  const field: FieldDef = { id: row.dataset.fid || fieldId(), label, type };
  const placeholderInput = row.querySelector<HTMLInputElement>('[data-placeholder]');
  const placeholder = (placeholderInput ? placeholderInput.value : (old?.placeholder ?? '')).trim().slice(0, 40);
  if (placeholder) field.placeholder = placeholder;
  const requiredInput = row.querySelector<HTMLInputElement>('[data-required]');
  if (requiredInput ? requiredInput.checked : !!old?.required) field.required = true;
  const unitInput = row.querySelector<HTMLInputElement>('[data-unit]');
  const unit = (unitInput ? unitInput.value : (old?.unit ?? '')).trim().slice(0, 8);
  if (unit) field.unit = unit;
  if (field.type === 'text' || field.type === 'number' || field.type === 'select' || field.type === 'select-add' || field.type === 'date') {
    const quickInput = row.querySelector<HTMLInputElement>('[data-quick]');
    if (quickInput ? quickInput.checked : !!old?.quick) field.quick = true;
  }
  const timeInput = row.querySelector<HTMLInputElement>('[data-time]');
  if (timeInput ? timeInput.checked : !!old?.withTime) field.withTime = true;
  if (old?.options) field.options = [...old.options];
  return field;
}

/** Drop editor-only leftovers so a saved category matches its field type. */
export function persistableField(field: FieldDef): FieldDef {
  const next: FieldDef = { id: field.id, label: field.label, type: field.type };
  const placeholder = field.placeholder?.trim().slice(0, 40);
  if (placeholder) next.placeholder = placeholder;
  if (field.required) next.required = true;
  if (field.type === 'text' || field.type === 'number' || field.type === 'select' || field.type === 'select-add' || field.type === 'date') {
    if (field.quick) next.quick = true;
  }
  if (field.type === 'number') {
    const unit = field.unit?.trim().slice(0, 8);
    if (unit) next.unit = unit;
  }
  if (field.type === 'date' && field.withTime) next.withTime = true;
  if (field.type === 'select' || field.type === 'select-add') {
    next.options = (field.options ?? []).map((option) => option.trim().slice(0, 40)).filter(Boolean).slice(0, 24);
  }
  return next;
}

export function categoryEditorMarkup(draft: Category): string {
  return editorHtml(draft, true, new Set());
}

function editorHtml(draft: Category, existing: boolean, openIds: ReadonlySet<string>): string {
  const colorOptions = [...new Set([...COLORS, draft.color])];
  const selectedIcon = ICON_OPTIONS.find((option) => option.icon === draft.icon);
  return `<label class="field" for="cat-name"><span>名前<i class="req">必須</i></span>
      <input id="cat-name" value="${esc(draft.name)}" maxlength="40" placeholder="コーヒー" />
    </label>
    <p class="hint">印</p>
    <p class="stamp-preview" aria-hidden="true" style="color:${esc(draft.color)}">${esc(stampFor(draft, true))}</p>
    <label class="field stamp-input" for="cat-stamp"><span>印の文字</span><input id="cat-stamp" data-stamp maxlength="2" value="${esc(draft.stamp ?? stampFor(draft, true))}" aria-label="印の文字（1文字）" /></label>
    <p class="hint">アイコン</p>
    <details class="icon-options"><summary><span class="emoji-mark">${esc(draft.icon)}</span> ${esc(selectedIcon?.name ?? 'アイコン')}を変更</summary>
      <div class="emoji-row">${ICON_OPTIONS.map((option) => `<button type="button" class="emoji-pick" data-icon="${esc(option.icon)}" aria-pressed="${draft.icon === option.icon ? 'true' : 'false'}" aria-label="${esc(option.name)}" title="${esc(option.name)}"><span class="emoji-mark">${option.icon}</span><span class="emoji-name">${esc(option.name)}</span></button>`).join('')}</div>
    </details>
    <h2>項目</h2>
    ${draft.fields.map((field, index) => fieldCardHtml(field, index, draft.fields.length, openIds.has(field.id))).join('')}
    <button type="button" class="btn ghost block field-add" data-testid="add-field">＋ 項目を追加</button>
    <p class="hint">印の色</p>
    <details class="color-options"><summary><span class="color-mark" style="background-color:${esc(draft.color)}"></span> 色を変更</summary>
      <div class="color-row">${colorOptions.map((color) => `<button type="button" class="color-pick" data-color="${esc(color)}" aria-label="印の色 ${esc(color)}" aria-pressed="${draft.color === color ? 'true' : 'false'}" style="background-color:${esc(color)}"></button>`).join('')}</div>
    </details>
    <label class="switch-row"><span>シークレット<small>一覧や集計では、表示するまで隠して暗号化する</small></span><input type="checkbox" id="cat-secret" ${draft.secret ? 'checked' : ''} /></label>
    <label class="switch-row"><span>履歴を管理する<small>記録ごとに完了・未完了を切り替えられる</small></span><input type="checkbox" id="cat-history" data-testid="cat-history" ${draft.history ? 'checked' : ''} /></label>
    <label class="switch-row"><span>自分だけにする（ふたりで共有しない）<small>オフのままなら、ふたりで共有する。オンにすると、この端末から出ない</small></span><input type="checkbox" id="cat-share" data-testid="cat-share" ${draft.sharing === 'private' ? 'checked' : ''} /></label>
    ${categoryNotifyHtml(draft)}
    ${existing ? '<button type="button" class="text-btn danger-text" data-testid="delete-category">このカテゴリをけす</button>' : ''}
    ${categorySaveBarHtml()}`;
}

export function categorySaveBarHtml(): string {
  return `<div class="cat-savebar">
    <p class="pin-error" data-form-error></p>
    <div class="cat-savebar-row">
      <button type="button" class="btn" data-testid="save-category">保存</button>
      <button type="button" class="btn ghost" data-testid="cancel-category">キャンセル</button>
    </div>
  </div>`;
}

export function fieldCardHtml(field: FieldDef, index: number, total: number, open: boolean): string {
  const named = field.label.trim();
  const options = field.options ?? [];
  const chips = options
    .map((option, optionIndex) => {
      const moveButtons = `<button type="button" class="opt-move" data-move-option="${optionIndex}" data-direction="-1" aria-label="${esc(option)}を上へ" ${optionIndex === 0 ? 'disabled' : ''}>↑</button><button type="button" class="opt-move" data-move-option="${optionIndex}" data-direction="1" aria-label="${esc(option)}を下へ" ${optionIndex === options.length - 1 ? 'disabled' : ''}>↓</button>`;
      return `<span class="opt-chip"><span>${esc(option)}</span>${moveButtons}<button type="button" data-remove-option="${optionIndex}" aria-label="${esc(option)}を消す">×</button></span>`;
    })
    .join('');
  const body = open
    ? `<div class="field-card-body">
        <label class="field-line">項目名
          <input data-label value="${esc(field.label)}" placeholder="項目名" maxlength="40" aria-label="項目名" />
        </label>
        <label class="field-line">種類
          <span class="select-shell type-shell"><select data-type aria-label="種類">${TYPES.map((type) => `<option value="${type.id}" ${type.id === field.type ? 'selected' : ''}>${type.label}</option>`).join('')}</select>${chevronSvg}</span>
        </label>
        ${field.type === 'number' ? `<label class="field-line">単位<input data-unit value="${esc(field.unit || '')}" maxlength="8" placeholder="杯" aria-label="単位" /></label>` : ''}
        ${field.type === 'date' ? `<label class="field-check"><input type="checkbox" data-time ${field.withTime ? 'checked' : ''} /> 時間も</label>` : ''}
        ${
          field.type === 'select' || field.type === 'select-add'
            ? `<div class="field-line">選択肢
                <div class="opt-chips">${chips}</div>
                <div class="opt-add">
                  <input data-option-draft type="text" maxlength="40" placeholder="新しい選択肢…" aria-label="新しい選択肢" enterkeyhint="done" />
                  <button type="button" class="btn tiny" data-add-option>追加</button>
                </div>
              </div>`
            : ''
        }
        <label class="field-line">入力例（任意）
          <input data-placeholder value="${esc(field.placeholder || '')}" maxlength="40" placeholder="入力例（任意）" aria-label="入力例（任意）" />
        </label>
        <div class="field-card-foot">
          <label class="field-check"><input type="checkbox" data-required ${field.required ? 'checked' : ''} /> 必須項目にする</label>
          ${(['text', 'number', 'select', 'select-add', 'date'].includes(field.type)) ? `<label class="field-check"><input type="checkbox" data-quick ${field.quick ? 'checked' : ''} /> 一覧で入力する</label>` : ''}
          <button type="button" class="text-btn" data-remove-field="${esc(field.id)}">この項目を削除</button>
        </div>
      </div>`
    : '';
  return `<div class="field-card${open ? ' is-open' : ''}" data-fid="${esc(field.id)}">
    <div class="field-card-head">
      <button type="button" class="field-card-toggle" data-field-toggle aria-expanded="${open ? 'true' : 'false'}">
        <span class="field-card-name${named ? '' : ' is-empty'}">${esc(named || '項目名')}</span>
        ${field.required ? '<i class="req">必須</i>' : ''}
        ${field.quick ? '<i class="quick-mark">一覧</i>' : ''}
        <span class="type-badge">${esc(fieldTypeBadge(field))}</span>
        <span class="field-chev" aria-hidden="true">${open ? '▴' : '▾'}</span>
      </button>
      <button type="button" class="icon-btn" data-field-move="-1" data-fid="${esc(field.id)}" aria-label="上へ" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-btn" data-field-move="1" data-fid="${esc(field.id)}" aria-label="下へ" ${index === total - 1 ? 'disabled' : ''}>↓</button>
    </div>
    ${body}
  </div>`;
}
