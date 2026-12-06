import { esc, safeColor } from '../html';
import { entryMatches, selectChoices, sortedEntries, type RangeFilter } from '../model';
import { navigate } from '../router';
import { app, quickAdd, saveEntry, setPrefill } from '../state';
import { toast } from '../toast';
import { renderEntryList } from '../ui';

export function renderCategory(root: HTMLElement, id: string): void {
  const category = app.categories.find((item) => item.id === id);
  if (!category) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const entries = app.entries.filter((entry) => entry.categoryId === category.id);
  const selects = category.fields.filter((field) => field.type === 'select');
  const quick = category.fields.find((field) => field.quick && field.type === 'number');
  let query = '';
  let range: RangeFilter = 'all';
  const filters: Record<string, string> = {};
  root.innerHTML = `<div class="cat-tools">
      <input data-testid="search" type="search" enterkeyhint="search" placeholder="さがす" autocomplete="off" aria-label="さがす" />
      <div class="chips">
        ${(['all', 'week', 'month'] as const)
          .map((item) => `<button type="button" class="chip" data-range="${item}" aria-pressed="${item === 'all' ? 'true' : 'false'}">${item === 'all' ? 'すべて' : item === 'week' ? '今週' : '今月'}</button>`)
          .join('')}
      </div>
      ${selects
        .map((field) => {
          const options = selectChoices(field, entries);
          return `<div class="chips" data-filter="${esc(field.id)}">${options
            .map(
              (option) =>
                `<button type="button" class="chip" data-filter-value="${esc(option)}">${esc(option)}</button>`,
            )
            .join('')}</div>`;
        })
        .join('')}
      <div class="row-actions">
        ${quick ? `<button type="button" class="btn" data-testid="quick-${esc(category.id)}">+1</button>` : ''}
        <button type="button" class="btn" data-testid="add-entry">追加</button>
        ${category.builtin === 'karaoke' ? '<button type="button" class="btn ghost" data-testid="open-want">歌いたい</button>' : ''}
        <button type="button" class="btn ghost" data-testid="edit-category" data-edit>編集</button>
      </div>
    </div>
    <div id="cat-list"></div>`;
  const list = root.querySelector<HTMLElement>('#cat-list')!;
  const input = root.querySelector<HTMLInputElement>('[data-testid="search"]')!;
  const draw = () => {
    const matched = sortedEntries(
      [category],
      entries.filter((entry) => entryMatches(entry, category, query, filters, range)),
    );
    renderEntryList(list, matched, app.categories, '該当する記録はないよ');
  };
  input.addEventListener('input', () => {
    query = input.value;
    draw();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-range]').forEach((button) => {
    button.addEventListener('click', () => {
      range = (button.dataset.range as RangeFilter) || 'all';
      root.querySelectorAll('[data-range]').forEach((item) => item.setAttribute('aria-pressed', item === button ? 'true' : 'false'));
      draw();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-filter]').forEach((group) => {
    const fieldId = group.dataset.filter || '';
    group.querySelectorAll<HTMLButtonElement>('[data-filter-value]').forEach((button) => {
      button.addEventListener('click', () => {
        const value = button.dataset.filterValue || '';
        const on = filters[fieldId] === value;
        filters[fieldId] = on ? '' : value;
        group.querySelectorAll('[data-filter-value]').forEach((item) => {
          item.setAttribute('aria-pressed', !on && item === button ? 'true' : 'false');
        });
        draw();
      });
    });
  });
  root.querySelector('[data-testid="add-entry"]')?.addEventListener('click', () => navigate(`/c/${category.id}/new`));
  root.querySelector('[data-edit]')?.addEventListener('click', () => navigate(`/categories/${category.id}`));
  root.querySelector('[data-testid="open-want"]')?.addEventListener('click', () => navigate('/want'));
  root.querySelector(`[data-testid="quick-${CSS.escape(category.id)}"]`)?.addEventListener('click', () => {
    void (async () => {
      const result = await quickAdd(category.id);
      if (result === 'form') navigate(`/c/${category.id}/new`);
      else toast(category.secret ? '残したよ' : `${category.name}を残したよ`);
    })();
  });
  draw();
}

export function renderWant(root: HTMLElement): void {
  const category = app.categories.find((item) => item.builtin === 'karaoke');
  if (!category) {
    root.innerHTML = '<div class="empty"><div class="empty-emoji">🎤</div><p>カラオケのカテゴリがないよ</p></div>';
    return;
  }
  const wants = sortedEntries(
    [category],
    app.entries.filter((entry) => entry.categoryId === category.id && entry.values.status === '歌いたい'),
  );
  root.innerHTML = `<div class="row-actions"><button type="button" class="btn" data-testid="add-want">歌いたいを追加</button></div><div id="want-list"></div>`;
  const list = root.querySelector<HTMLElement>('#want-list');
  if (!list) return;
  if (!wants.length) {
    list.innerHTML = '<div class="empty"><div class="empty-emoji">🎵</div><p>歌いたい曲はまだないよ</p></div>';
  } else {
    list.innerHTML = `<div class="list">${wants
      .map((entry) => {
        const song = typeof entry.values.song === 'string' ? entry.values.song : '（無題）';
        const artist = typeof entry.values.artist === 'string' ? entry.values.artist : '';
        return `<div class="card">
          <button type="button" class="card-main" data-entry="${esc(entry.id)}">
            <span class="card-icon" style="background:${safeColor(category.color)}22">${esc(category.icon)}</span>
            <span class="card-body"><span class="card-title">${esc(song)}</span><span class="card-sub">${esc(artist)}</span></span>
          </button>
          <button type="button" class="btn tiny" data-sung="${esc(entry.id)}">歌った</button>
        </div>`;
      })
      .join('')}</div>`;
  }
  root.querySelector('[data-testid="add-want"]')?.addEventListener('click', () => {
    setPrefill(category.id, { status: '歌いたい' });
    navigate(`/c/${category.id}/new`);
  });
  list.querySelectorAll<HTMLButtonElement>('[data-entry]').forEach((button) => {
    button.addEventListener('click', () => navigate(`/e/${button.dataset.entry || ''}`));
  });
  list.querySelectorAll<HTMLButtonElement>('[data-sung]').forEach((button) => {
    button.addEventListener('click', () => {
      const entry = app.entries.find((item) => item.id === button.dataset.sung);
      if (!entry) return;
      void saveEntry({ ...entry, updatedAt: Date.now(), values: { ...entry.values, status: '歌った' } });
    });
  });
}
