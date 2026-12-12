import { esc } from '../html';
import { entryMatches, groupByDay, selectChoices, sortedEntries, type RangeFilter } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app, saveEntry, setPrefill } from '../state';
import { renderDayGroups } from '../ui';

export function renderCategory(root: HTMLElement, id: string): void {
  const category = app.categories.find((item) => item.id === id);
  if (!category) {
    root.innerHTML = '<p>カテゴリが見つからないよ</p>';
    return;
  }
  const entries = app.entries.filter((entry) => entry.categoryId === category.id);
  const selects = category.fields.filter((field) => field.type === 'select' || field.type === 'select-add');
  let query = '';
  let range: RangeFilter = 'all';
  let fav = false;
  const filters: Record<string, string> = {};
  root.innerHTML = `<div class="cat-tools">
      <input data-testid="search" type="search" enterkeyhint="search" placeholder="さがす" autocomplete="off" aria-label="さがす" />
      <div class="chips">
        ${(['all', 'week', 'month'] as const)
          .map((item) => `<button type="button" class="chip" data-range="${item}" aria-pressed="${item === 'all' ? 'true' : 'false'}">${item === 'all' ? 'すべて' : item === 'week' ? '今週' : '今月'}</button>`)
          .join('')}
        <button type="button" class="chip" data-testid="category-favorites" data-pin aria-pressed="false" aria-label="お気に入り">★</button>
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
    </div>
    <div id="cat-list"></div>`;
  const list = root.querySelector<HTMLElement>('#cat-list')!;
  const input = root.querySelector<HTMLInputElement>('[data-testid="search"]')!;
  const draw = () => {
    const matched = entries.filter((entry) => {
      if (fav && !entry.pinned) return false;
      return entryMatches(entry, category, query, filters, range);
    });
    const narrowed = Boolean(query.trim() || range !== 'all' || fav || Object.values(filters).some(Boolean));
    renderDayGroups(list, groupByDay([category], matched), app.categories, narrowed ? '該当する記録はないよ' : '記録はまだないよ');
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
  root.querySelector<HTMLButtonElement>('[data-pin]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (!(button instanceof HTMLButtonElement)) return;
    fav = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', fav ? 'true' : 'false');
    draw();
  });
  draw();
}

export function renderWant(root: HTMLElement): void {
  const category = app.categories.find((item) => item.builtin === 'karaoke');
  if (!category) {
    root.innerHTML = '<div class="empty"><p>カラオケのカテゴリがないよ</p></div>';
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
    list.innerHTML = '<div class="empty"><p>歌いたい曲はまだないよ</p></div>';
  } else {
    list.innerHTML = `<ul class="ruled">${wants
      .map((entry) => {
        const song = typeof entry.values.song === 'string' ? entry.values.song : '（無題）';
        const artist = typeof entry.values.artist === 'string' ? entry.values.artist : '';
        return `<li class="ruled-row has-action">
          <button type="button" class="ruled-main" data-entry="${esc(entry.id)}">
            <span class="t"></span>
            <span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>
            <span class="ti">${esc(song)}<span class="me">${esc(artist)}</span></span>
            <span class="v"></span>
          </button>
          <button type="button" class="btn tiny" data-sung="${esc(entry.id)}">歌った</button>
        </li>`;
      })
      .join('')}</ul>`;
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
