import { entryYears, groupByDay, entryMatches, occurredAt, type RangeFilter } from '../model';
import { app } from '../state';
import { renderDayGroups } from '../ui';

export function renderTimeline(root: HTMLElement, favorites = false): void {
  const hidden = app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
  let query = '';
  let range: RangeFilter = 'all';
  let year: number | null = null;
  let completion: 'all' | 'open' | 'completed' = 'all';
  let fav = favorites;
  root.innerHTML = `<div class="view-find">
      <input data-testid="timeline-search" type="search" enterkeyhint="search" placeholder="記録をさがす" autocomplete="off" aria-label="記録をさがす" />
      <p class="search-count" data-testid="timeline-count" aria-live="polite"></p>
      <details class="search-filters">
        <summary>期間で絞り込む</summary>
        <div class="search-filter-content">
          <div class="chips">
            <button type="button" class="chip" data-range="all" aria-pressed="true">すべて</button>
            <button type="button" class="chip" data-range="week" aria-pressed="false">今週</button>
            <button type="button" class="chip" data-range="month" aria-pressed="false">今月</button>
            <label class="search-year">年
              <select data-testid="timeline-year"><option value="">すべて</option>${entryYears(app.categories, app.entries).map((item) => `<option value="${item}">${item}年</option>`).join('')}</select>
            </label>
            <button type="button" class="chip" data-testid="timeline-favorites" data-pin aria-pressed="${fav ? 'true' : 'false'}">★ お気に入り</button>
          </div>
          ${app.categories.some((category) => category.history) ? `<div class="chips" aria-label="完了状態">
            <button type="button" class="chip" data-completion="all" aria-pressed="true">すべて</button>
            <button type="button" class="chip" data-completion="open" aria-pressed="false">未完了</button>
            <button type="button" class="chip" data-completion="completed" aria-pressed="false">完了</button>
          </div>` : ''}
        </div>
      </details>
    </div>
    ${hidden}
    <div id="feed"></div>`;
  const feed = root.querySelector<HTMLElement>('#feed');
  const input = root.querySelector<HTMLInputElement>('[data-testid="timeline-search"]');
  const count = root.querySelector<HTMLElement>('[data-testid="timeline-count"]');
  const rangeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-range]')];
  const completionButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-completion]')];
  if (!feed || !input) return;
  const draw = () => {
    const matched = app.entries.filter((entry) => {
      if (fav && !entry.pinned) return false;
      const category = app.categories.find((item) => item.id === entry.categoryId);
      if (!category) return false;
      if (year !== null && new Date(occurredAt(entry, category)).getFullYear() !== year) return false;
      if (completion === 'open' && (!category.history || entry.completed)) return false;
      if (completion === 'completed' && (!category.history || !entry.completed)) return false;
      return entryMatches(entry, category, query, {}, range);
    });
    const narrowed = query.trim() || range !== 'all' || year !== null || fav || completion !== 'all';
    if (count) count.textContent = `絞り込み結果 ${matched.length}件 / ${app.entries.length}件`;
    renderDayGroups(feed, groupByDay(app.categories, matched), app.categories, narrowed ? '該当する記録はないよ' : '記録はまだないよ');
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
  root.querySelector<HTMLSelectElement>('[data-testid="timeline-year"]')?.addEventListener('change', (event) => {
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
  root.querySelector<HTMLButtonElement>('[data-pin]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (!(button instanceof HTMLButtonElement)) return;
    fav = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', fav ? 'true' : 'false');
    draw();
  });
  draw();
}
