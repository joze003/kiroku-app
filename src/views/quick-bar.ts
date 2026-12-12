import { planQuickEntry, quickField } from '../entry-plan';
import { chevronSvg, esc, uid } from '../html';
import { resolveQuickCategoryId } from '../quick-pref';
import { navigate } from '../router';
import { app, saveEntry, setPrefill } from '../state';
import { toast } from '../toast';
import type { Category, Entry } from '../types';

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

export function mountQuickEntry(host: HTMLElement, preferredId?: string): void {
  const categories = app.categories;
  if (!categories.length) {
    host.replaceChildren();
    return;
  }
  const ids = categories.map((category) => category.id);
  const selected = preferredId && ids.includes(preferredId) ? preferredId : resolveQuickCategoryId(ids);
  host.innerHTML = quickEntryHtml(categories, selected);
  const form = host.querySelector('form');
  const select = host.querySelector<HTMLSelectElement>('[data-testid="quick-category"]');
  const input = host.querySelector<HTMLInputElement>('[data-testid="quick-input"]');
  const error = host.querySelector('[data-quick-error]');
  const button = host.querySelector<HTMLButtonElement>('[data-testid="quick-save"]');
  if (!form || !select || !input || !button) return;
  const line = input;
  const saveButton = button;
  const paint = () => {
    const category = categories.find((item) => item.id === select.value);
    const field = category ? quickField(category) : undefined;
    line.placeholder = field?.label || 'メモ';
    line.setAttribute('aria-label', field?.label || '記録');
    line.inputMode = field?.type === 'number' ? 'decimal' : 'text';
  };
  select.addEventListener('change', () => {
    if (error) error.textContent = '';
    paint();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const category = categories.find((item) => item.id === select.value);
    if (!category) return;
    void submit(category);
  });
  paint();

  async function submit(category: Category): Promise<void> {
    const plan = planQuickEntry(category, line.value);
    if (plan.action === 'invalid') {
      if (error) error.textContent = plan.message;
      line.focus();
      return;
    }
    if (plan.action === 'form') {
      setPrefill(category.id, plan.values);
      toast('続きを書いてね');
      navigate(`/c/${category.id}/new`, location.hash.replace(/^#/, '') || '/');
      return;
    }
    saveButton.disabled = true;
    const now = Date.now();
    const entry: Entry = {
      id: uid(),
      categoryId: category.id,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      values: plan.values,
    };
    try {
      await saveEntry(entry);
      toast('残したよ');
    } catch {
      saveButton.disabled = false;
      if (error) error.textContent = '残せなかった';
    }
  }
}
