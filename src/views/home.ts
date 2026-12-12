import { esc } from '../html';
import { dayKey, occurredAt, sortedEntries, templateLabel, todayISO } from '../model';
import { stampFor } from '../present';
import { navigate } from '../router';
import { app, createFromTemplate, quickAdd, recentTemplates } from '../state';
import { toast } from '../toast';
import type { Category } from '../types';
import { hiddenRow, renderEntryList } from '../ui';

function quickButton(category: Category): string {
  const quick = category.fields.some((field) => field.quick && field.type === 'number');
  const plus = quick ? '＋1' : '＋';
  return `<div class="stamp">
    <button type="button" class="stamp-open" data-open="${esc(category.id)}" aria-label="${esc(category.name)}を開く">
      <span class="k">${esc(stampFor(category))}</span>
    </button>
    <div class="row">
      <button type="button" class="stamp-name" data-open="${esc(category.id)}">${esc(category.name)}</button>
      <button type="button" class="plus" data-testid="quick-${esc(category.id)}" data-quick="${esc(category.id)}" aria-label="${esc(category.name)}を記録">${plus}</button>
    </div>
  </div>`;
}

export function renderHome(root: HTMLElement): void {
  const templates = recentTemplates();
  const favorites = app.entries.filter((entry) => entry.pinned).slice(0, 8);
  const today = todayISO();
  const ordered = sortedEntries(app.categories, app.entries);
  const todays = ordered.filter((entry) => {
    const category = app.categories.find((item) => item.id === entry.categoryId);
    return category ? dayKey(occurredAt(entry, category)) === today : false;
  });
  const earlier = ordered
    .filter((entry) => {
      const category = app.categories.find((item) => item.id === entry.categoryId);
      return category ? dayKey(occurredAt(entry, category)) !== today : false;
    })
    .slice(0, 5);
  const now = new Date();
  root.innerHTML = `<section class="section">
      <h2>つける<small>押すとすぐ記録</small></h2>
      <div class="stamps">${app.categories.map(quickButton).join('') || '<p class="hint">カテゴリがまだないよ</p>'}</div>
    </section>
    <section class="section">
      <h2>帳<small>ログイン</small></h2>
      <button type="button" class="menu-item" data-testid="home-accounts">
        <span class="mi-icon">鍵</span>
        <span>アカウント帳</span>
        <span class="chev">›</span>
      </button>
    </section>
    ${
      templates.length
        ? `<section class="section"><h2>もう一度</h2><div class="chips">${templates
            .map(
              (item) =>
                `<button type="button" class="chip" data-template="${esc(item.entry.id)}"><span class="mini-stamp" aria-hidden="true">${esc(stampFor(item.category))}</span>${esc(item.label)}</button>`,
            )
            .join('')}</div></section>`
        : ''
    }
    ${
      favorites.length
        ? `<section class="section"><h2>お気に入り</h2><div class="chips">${favorites
            .map((entry) => {
              const category = app.categories.find((item) => item.id === entry.categoryId);
              return category
                ? `<button type="button" class="chip" data-template="${esc(entry.id)}"><span class="mini-stamp">${esc(stampFor(category))}</span>${esc(templateLabel(entry, category))}</button>`
                : '';
            })
            .join('')}</div></section>`
        : ''
    }
    <section class="section"><h2>きょうの頁<small>${now.getMonth() + 1}/${now.getDate()}</small></h2><div id="today-list"></div></section>
    ${earlier.length ? '<section class="section"><h2>このまえ</h2><div id="earlier-list"></div></section>' : ''}`;
  const todayList = root.querySelector<HTMLElement>('#today-list');
  const earlierList = root.querySelector<HTMLElement>('#earlier-list');
  if (todayList) {
    renderEntryList(todayList, todays, app.categories, 'きょうはまだ。上のボタンから残せるよ');
    if (app.secretEntryCount && !app.showSecrets) todayList.insertAdjacentHTML('beforeend', hiddenRow(app.secretEntryCount));
  }
  if (earlierList) renderEntryList(earlierList, earlier, app.categories, '');
  root.querySelectorAll<HTMLButtonElement>('[data-quick]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.quick;
      if (id) void onQuick(id, button);
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/c/${button.dataset.open || ''}`));
  });
  root.querySelector('[data-testid="home-accounts"]')?.addEventListener('click', () => navigate('/accounts'));
  root.querySelectorAll<HTMLButtonElement>('[data-template]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.template;
      const entry = app.entries.find((item) => item.id === id);
      if (!entry) return;
      void onTemplate(entry.id, button);
    });
  });
}

async function onQuick(categoryId: string, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const result = await quickAdd(categoryId);
    if (result === 'form') {
      navigate(`/c/${categoryId}/new`);
      return;
    }
    navigator.vibrate?.(12);
    const category = app.categories.find((item) => item.id === categoryId);
    toast(category?.secret ? '残したよ' : `${category?.name ?? ''}を残したよ`, {
      label: '編集',
      run: () => navigate(`/e/${result.id}`),
    });
  } catch {
    toast('残せなかった');
  }
}

async function onTemplate(entryId: string, button: HTMLButtonElement): Promise<void> {
  const source = app.entries.find((entry) => entry.id === entryId);
  if (!source) return;
  button.disabled = true;
  try {
    const created = await createFromTemplate(source);
    const category = app.categories.find((item) => item.id === source.categoryId);
    navigator.vibrate?.(12);
    toast(category?.secret ? '残したよ' : `${category?.name ?? ''}を残したよ`, {
      label: '編集',
      run: () => navigate(`/e/${created.id}`),
    });
  } catch {
    toast('残せなかった');
  }
}
