import { confirmDialog } from '../dialog';
import { chevronSvg, esc, uid } from '../html';
import { COLORS, ICONS, isSharedCategory, splitOptions } from '../model';
import { stampFor, stampTone } from '../present';
import { navigate } from '../router';
import { quickCategoryId, resolveQuickCategoryId, setQuickCategoryId } from '../quick-pref';
import { app, deleteCategory, moveCategory, saveCategory, setShowSecrets } from '../state';
import { toast } from '../toast';
import type { Category, FieldDef, FieldType } from '../types';

const TYPES: { id: FieldType; label: string }[] = [
  { id: 'text', label: 'テキスト' },
  { id: 'number', label: '数字' },
  { id: 'rating', label: '評価' },
  { id: 'date', label: '日付' },
  { id: 'select', label: '選択' },
  { id: 'checkbox', label: 'チェック' },
];

export function renderCategories(root: HTMLElement): void {
  const rows = [...app.categories].sort((a, b) => a.sort - b.sort);
  const selected = resolveQuickCategoryId(rows.map((category) => category.id));
  const picker = rows.length
    ? `<label class="quick-default" for="default-quick"><span>クイックの既定<small>クイック入力で、最初に選ばれる</small></span><span class="select-shell"><select id="default-quick" data-testid="default-quick-category">${rows
        .map((category) => `<option value="${esc(category.id)}" ${category.id === selected ? 'selected' : ''}>${esc(category.name)}</option>`)
        .join('')}</select>${chevronSvg}</span></label>`
    : '';
  root.innerHTML = `${
    app.secretCategoryCount && !app.showSecrets
      ? `<button type="button" class="callout as-button" data-testid="reveal-secrets">シークレットのカテゴリが ${app.secretCategoryCount} 件あるよ。表示すると編集できる</button>`
      : ''
  }
  ${picker}
  <div class="list">${rows
    .map(
      (category, index) => `<div class="cat-line">
        <button type="button" class="card-main" data-id="${esc(category.id)}">
          <span class="t"></span>
          <span class="c ${stampTone(category)}">${esc(stampFor(category))}</span>
          <span class="ti">${esc(category.name)}<span class="me">${category.secret ? 'シークレット' : `${category.fields.length}項目`} · ${isSharedCategory(category) ? '共有' : '自分だけ'}</span></span>
        </button>
        <button type="button" class="cat-edit" data-edit="${esc(category.id)}" aria-label="${esc(category.name)}を編集">編集</button>
        <button type="button" class="icon-btn" data-move="-1" data-id="${esc(category.id)}" aria-label="上へ" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="icon-btn" data-move="1" data-id="${esc(category.id)}" aria-label="下へ" ${index === rows.length - 1 ? 'disabled' : ''}>↓</button>
      </div>`,
    )
    .join('')}</div>
  <button type="button" class="btn block" data-testid="add-category">カテゴリを追加</button>`;
  root.querySelector('[data-testid="reveal-secrets"]')?.addEventListener('click', () => {
    void setShowSecrets(true);
  });
  root.querySelector('[data-testid="add-category"]')?.addEventListener('click', () => navigate('/categories/new'));
  root.querySelector<HTMLSelectElement>('[data-testid="default-quick-category"]')?.addEventListener('change', (event) => {
    const select = event.currentTarget;
    if (select instanceof HTMLSelectElement) setQuickCategoryId(select.value);
  });
  root.querySelectorAll<HTMLButtonElement>('.card-main').forEach((button) => {
    button.addEventListener('click', () => navigate(`/c/${button.dataset.id || ''}`));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/categories/${button.dataset.edit || ''}`));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => {
    button.addEventListener('click', () => {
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
    ? { ...structuredClone(existing), sharing: isSharedCategory(existing) ? 'shared' : 'private' }
    : {
        id: uid(),
        name: '',
        icon: '📝',
        color: COLORS[3] || '#81B29A',
        secret: false,
        sort: Math.max(0, ...app.categories.map((category) => category.sort)) + 10,
        fields: [{ id: fieldId(), label: 'メモ', type: 'text' }],
        sharing: 'shared',
      };
  const paint = () => {
    root.innerHTML = editorHtml(draft, !!existing);
    bind();
  };
  const read = () => {
    draft.name = root.querySelector<HTMLInputElement>('#cat-name')?.value.trim() ?? draft.name;
    draft.secret = !!root.querySelector<HTMLInputElement>('#cat-secret')?.checked;
    draft.sharing = root.querySelector<HTMLInputElement>('#cat-share')?.checked ? 'private' : 'shared';
    const previous = new Map(draft.fields.map((field) => [field.id, field]));
    const next: FieldDef[] = [];
    root.querySelectorAll<HTMLElement>('[data-fid]').forEach((row) => {
      const fid = row.dataset.fid || fieldId();
      const type = (row.querySelector<HTMLSelectElement>('[data-type]')?.value || 'text') as FieldType;
      const label = row.querySelector<HTMLInputElement>('[data-label]')?.value.trim() || '';
      const field: FieldDef = { id: fid, label, type };
      const old = previous.get(fid);
      if (old?.placeholder) field.placeholder = old.placeholder;
      if (row.querySelector<HTMLInputElement>('[data-required]')?.checked) field.required = true;
      if (type === 'number') {
        const unit = row.querySelector<HTMLInputElement>('[data-unit]')?.value.trim() || '';
        if (unit) field.unit = unit.slice(0, 8);
        if (row.querySelector<HTMLInputElement>('[data-quick]')?.checked) field.quick = true;
      }
      if (type === 'date' && row.querySelector<HTMLInputElement>('[data-time]')?.checked) field.withTime = true;
      if (type === 'select') {
        field.options = splitOptions(row.querySelector<HTMLInputElement>('[data-options]')?.value || '');
      }
      next.push(field);
    });
    let seenQuick = false;
    for (const field of next) {
      if (!field.quick) continue;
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
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        draft.color = button.dataset.color || draft.color;
        paint();
      });
    });
    root.querySelectorAll<HTMLSelectElement>('[data-type]').forEach((select) => {
      select.addEventListener('change', () => {
        const row = select.closest<HTMLElement>('[data-fid]');
        if (!row) return;
        const type = select.value;
        const options = row.querySelector<HTMLElement>('[data-options-wrap]');
        const unit = row.querySelector<HTMLElement>('[data-unit-wrap]');
        const quick = row.querySelector<HTMLElement>('[data-quick-wrap]');
        const time = row.querySelector<HTMLElement>('[data-time-wrap]');
        if (options) options.hidden = type !== 'select';
        if (unit) unit.hidden = type !== 'number';
        if (quick) quick.hidden = type !== 'number';
        if (time) time.hidden = type !== 'date';
      });
    });
    root.querySelector('[data-testid="add-field"]')?.addEventListener('click', () => {
      read();
      draft.fields.push({ id: fieldId(), label: '', type: 'text' });
      paint();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-remove-field]').forEach((button) => {
      button.addEventListener('click', () => {
        read();
        draft.fields = draft.fields.filter((field) => field.id !== button.dataset.removeField);
        if (!draft.fields.length) draft.fields.push({ id: fieldId(), label: 'メモ', type: 'text' });
        paint();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-field-move]').forEach((button) => {
      button.addEventListener('click', () => {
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
    root.querySelector('[data-testid="delete-category"]')?.addEventListener('click', () => {
      void remove();
    });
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
    if (draft.fields.some((field) => field.type === 'select' && !field.options?.length)) {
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
      await saveCategory(draft);
      toast('残したよ');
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
    if (quickCategoryId() === draft.id) setQuickCategoryId('');
    navigate('/categories');
  };
  paint();
}

function fieldId(): string {
  return `f_${uid().replace(/-/g, '').slice(0, 10)}`;
}

function editorHtml(draft: Category, existing: boolean): string {
  return `<label class="field" for="cat-name"><span>名前<i class="req">必須</i></span>
      <input id="cat-name" value="${esc(draft.name)}" maxlength="40" placeholder="コーヒー" />
    </label>
    <p class="hint">印</p>
    <p class="stamp-preview" aria-hidden="true">${esc(stampFor(draft))}</p>
    <p class="hint">アイコン</p>
    <div class="emoji-row">${ICONS.map((icon) => `<button type="button" class="emoji-pick" data-icon="${esc(icon)}" aria-pressed="${draft.icon === icon ? 'true' : 'false'}">${icon}</button>`).join('')}</div>
    <p class="hint">色</p>
    <div class="color-row">${COLORS.map((color) => `<button type="button" class="color-pick" data-color="${color}" style="background:${color}" aria-pressed="${draft.color === color ? 'true' : 'false'}" aria-label="色"></button>`).join('')}</div>
    <label class="switch-row"><span>シークレット<small>一覧や集計では、表示するまで隠して暗号化する</small></span><input type="checkbox" id="cat-secret" ${draft.secret ? 'checked' : ''} /></label>
    <label class="switch-row"><span>自分だけにする（ふたりで共有しない）<small>オフのままなら、ふたりで共有する。オンにすると、この端末から出ない</small></span><input type="checkbox" id="cat-share" data-testid="cat-share" ${draft.sharing === 'private' ? 'checked' : ''} /></label>
    <h2>項目</h2>
    ${draft.fields.map((field, index) => fieldEditor(field, index, draft.fields.length)).join('')}
    <button type="button" class="btn ghost block" data-testid="add-field">項目を追加</button>
    <div class="form-actions"><button type="button" class="btn block" data-testid="save-category">記す</button></div>
    ${existing ? '<button type="button" class="text-btn danger-text" data-testid="delete-category">このカテゴリをけす</button>' : ''}
    <p class="pin-error" data-form-error></p>`;
}

function fieldEditor(field: FieldDef, index: number, total: number): string {
  return `<div class="field-edit" data-fid="${esc(field.id)}">
    <div class="field-edit-top">
      <input data-label value="${esc(field.label)}" placeholder="項目名" maxlength="40" aria-label="項目名" />
      <select data-type aria-label="種類">${TYPES.map((type) => `<option value="${type.id}" ${type.id === field.type ? 'selected' : ''}>${type.label}</option>`).join('')}</select>
    </div>
    <div data-options-wrap ${field.type === 'select' ? '' : 'hidden'}><input data-options value="${esc((field.options || []).join('、'))}" placeholder="選択肢を、で区切る" aria-label="選択肢" /></div>
    <div class="field-flags">
      <label><input type="checkbox" data-required ${field.required ? 'checked' : ''} /> 必須</label>
      <label data-unit-wrap ${field.type === 'number' ? '' : 'hidden'}>単位 <input data-unit value="${esc(field.unit || '')}" maxlength="8" /></label>
      <label data-quick-wrap ${field.type === 'number' ? '' : 'hidden'}><input type="checkbox" data-quick ${field.quick ? 'checked' : ''} /> ＋1</label>
      <label data-time-wrap ${field.type === 'date' ? '' : 'hidden'}><input type="checkbox" data-time ${field.withTime ? 'checked' : ''} /> 時間も</label>
      <span class="spacer"></span>
      <button type="button" class="icon-btn" data-field-move="-1" data-fid="${esc(field.id)}" aria-label="上へ" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-btn" data-field-move="1" data-fid="${esc(field.id)}" aria-label="下へ" ${index === total - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" class="text-btn" data-remove-field="${esc(field.id)}">けす</button>
    </div>
  </div>`;
}
