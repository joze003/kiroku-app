import { groupByDay, entryMatches, type RangeFilter } from '../model';
import { app } from '../state';
import { renderDayGroups } from '../ui';

export function renderTimeline(root: HTMLElement, favorites = false): void {
  const hidden = app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
  let query = '';
  let range: RangeFilter = 'all';
  let fav = favorites;
  root.innerHTML = `<div class="view-find">
      <input data-testid="timeline-search" type="search" enterkeyhint="search" placeholder="記録をさがす" autocomplete="off" aria-label="記録をさがす" />
      <div class="chips">
        <button type="button" class="chip" data-range="all" aria-pressed="true">すべて</button>
        <button type="button" class="chip" data-range="week" aria-pressed="false">今週</button>
        <button type="button" class="chip" data-range="month" aria-pressed="false">今月</button>
        <button type="button" class="chip" data-testid="timeline-favorites" data-pin aria-pressed="${fav ? 'true' : 'false'}">★ お気に入り</button>
      </div>
    </div>
    ${hidden}
    <div id="feed"></div>`;
  const feed = root.querySelector<HTMLElement>('#feed');
  const input = root.querySelector<HTMLInputElement>('[data-testid="timeline-search"]');
  if (!feed || !input) return;
  const draw = () => {
    const matched = app.entries.filter((entry) => {
      if (fav && !entry.pinned) return false;
      const category = app.categories.find((item) => item.id === entry.categoryId);
      return category ? entryMatches(entry, category, query, {}, range) : false;
    });
    const narrowed = query.trim() || range !== 'all' || fav;
    renderDayGroups(feed, groupByDay(app.categories, matched), app.categories, narrowed ? '該当する記録はないよ' : '記録はまだないよ');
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
  root.querySelector<HTMLButtonElement>('[data-pin]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (!(button instanceof HTMLButtonElement)) return;
    fav = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', fav ? 'true' : 'false');
    draw();
  });
  draw();
}
