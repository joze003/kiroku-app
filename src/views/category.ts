import { isDayOneCategory } from '../dayone';
import { esc } from '../html';
import { entryMatches, entryYears, groupByDay, occurredAt, selectChoices, sortedEntries, valueHas, type RangeFilter } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app, saveEntry, setPrefill } from '../state';
import { renderDayGroups } from '../ui';
import { prepareDayOneBulk } from './dayone-bulk';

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
  let year: number | null = null;
  let completion: 'all' | 'open' | 'completed' = 'all';
  const filters: Record<string, string> = {};
  const dayOne = isDayOneCategory(category);
  const unlinked = entries.filter((entry) => entry.dayOneLinked !== true).length;
  root.innerHTML = `${dayOne ? `<div class="dayone-tools"><button type="button" class="btn ghost" data-testid="dayone-bulk">まとめて送る</button><span class="dayone-count">未連携 ${unlinked}件</span></div>` : ''}<div class="cat-tools">
      <input data-testid="search" type="search" enterkeyhint="search" placeholder="さがす" autocomplete="off" aria-label="さがす" />
      <p class="search-count" data-testid="search-count" aria-live="polite"></p>
      <details class="search-filters">
        <summary>期間・項目で絞り込む</summary>
        <div class="search-filter-content">
          <div class="chips">
            ${(['all', 'week', 'month'] as const)
              .map((item) => `<button type="button" class="chip" data-range="${item}" aria-pressed="${item === 'all' ? 'true' : 'false'}">${item === 'all' ? 'すべて' : item === 'week' ? '今週' : '今月'}</button>`)
              .join('')}
            <label class="search-year">年
              <select data-testid="search-year"><option value="">すべて</option>${entryYears([category], entries).map((item) => `<option value="${item}">${item}年</option>`).join('')}</select>
            </label>
          </div>
          ${category.history ? `<div class="chips" aria-label="完了状態">
            <button type="button" class="chip" data-completion="all" aria-pressed="true">すべて</button>
            <button type="button" class="chip" data-completion="open" aria-pressed="false">未完了</button>
            <button type="button" class="chip" data-completion="completed" aria-pressed="false">完了</button>
          </div>` : ''}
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
      </details>
    </div>
    <div id="cat-list"><div id="cat-open"></div><div id="cat-completed"></div></div>`;
  const openList = root.querySelector<HTMLElement>('#cat-open')!;
  const completedList = root.querySelector<HTMLElement>('#cat-completed')!;
  const input = root.querySelector<HTMLInputElement>('[data-testid="search"]')!;
  const count = root.querySelector<HTMLElement>('[data-testid="search-count"]');
  const rangeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-range]')];
  const completionButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-completion]')];
  const draw = () => {
    const matched = entries.filter((entry) => {
      if (year !== null && new Date(occurredAt(entry, category)).getFullYear() !== year) return false;
      if (completion === 'open' && entry.completed) return false;
      if (completion === 'completed' && !entry.completed) return false;
      return entryMatches(entry, category, query, filters, range);
    });
    const narrowed = Boolean(query.trim() || range !== 'all' || year !== null || completion !== 'all' || Object.values(filters).some(Boolean));
    if (count) count.textContent = narrowed ? `絞り込み結果 ${matched.length}件 / ${entries.length}件` : '';
    if (!category.history) {
      completedList.innerHTML = '';
      renderDayGroups(openList, groupByDay([category], matched), app.categories, narrowed ? '該当する記録はないよ' : '記録はまだないよ', Date.now(), dayOne, narrowed);
      return;
    }
    const open = matched.filter((entry) => !entry.completed);
    const completed = matched.filter((entry) => entry.completed);
    openList.innerHTML = '<section class="section"><h2>未完了</h2><div data-entry-groups></div></section>';
    renderDayGroups(openList.querySelector<HTMLElement>('[data-entry-groups]')!, groupByDay([category], open), app.categories, narrowed ? '該当する記録はないよ' : '記録はまだないよ', Date.now(), dayOne, narrowed);
    if (completed.length) {
      completedList.innerHTML = '<section class="section"><h2>完了項目</h2><div data-entry-groups></div></section>';
      renderDayGroups(completedList.querySelector<HTMLElement>('[data-entry-groups]')!, groupByDay([category], completed), app.categories, '', Date.now(), dayOne, narrowed);
    } else {
      completedList.innerHTML = '';
    }
  };
  input.addEventListener('input', () => {
    query = input.value;
    draw();
  });
  rangeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      range = (button.dataset.range as RangeFilter) || 'all';
      rangeButtons.forEach((item) => item.setAttribute('aria-pressed', item === button ? 'true' : 'false'));
      draw();
    });
  });
  root.querySelector<HTMLSelectElement>('[data-testid="search-year"]')?.addEventListener('change', (event) => {
    const value = (event.currentTarget as HTMLSelectElement).value;
    year = value ? Number(value) : null;
    draw();
  });
  completionButtons.forEach((button) => {
    button.addEventListener('click', () => {
      completion = (button.dataset.completion as typeof completion) || 'all';
      completionButtons.forEach((item) =>
        item.setAttribute('aria-pressed', item === button ? 'true' : 'false'),
      );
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
  root.querySelector('[data-testid="dayone-bulk"]')?.addEventListener('click', () => {
    prepareDayOneBulk(category.id);
    navigate(`/c/${category.id}/send`, `/c/${category.id}`);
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
    app.entries.filter((entry) => entry.categoryId === category.id && valueHas(entry.values.status, '歌いたい')),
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
