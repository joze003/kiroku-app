import { esc } from '../html';
import { addDays, countsByDay, dayKey, formatDayHeading, formatMonth, heatLevel, occurredAt, sortedEntries, startOfWeek } from '../model';
import { navigate } from '../router';
import { app } from '../state';
import { renderEntryList } from '../ui';

let cursor = new Date();

const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日'];

export function renderCalendar(root: HTMLElement): void {
  const paint = () => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const counts = countsByDay(app.categories, app.entries);
    const today = dayKey(Date.now());
    root.innerHTML = `${secretNote()}
      <div class="cal-head">
        <button type="button" class="icon-btn" data-month="-1" aria-label="前の月">‹</button>
        <h2>${esc(formatMonth(year, month))}</h2>
        <button type="button" class="icon-btn" data-month="1" aria-label="次の月">›</button>
      </div>
      <p class="hint">ここ数週間</p>
      <div class="heat-wrap"><div class="heat">${heatCells(counts, today)}</div></div>
      <div class="legend"><i class="lv0"></i><span>すくない</span><i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><span>おおい</span></div>
      <div class="weekdays">${WEEKDAYS.map((day) => `<span>${day}</span>`).join('')}</div>
      <div class="month">${monthCells(year, month, counts, today)}</div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-month]').forEach((button) => {
      button.addEventListener('click', () => {
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + Number(button.dataset.month), 1);
        paint();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-day]').forEach((button) => {
      button.addEventListener('click', () => navigate(`/calendar/${button.dataset.day || ''}`));
    });
  };
  paint();
}

function secretNote(): string {
  return app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
}

function heatCells(counts: Map<string, number>, today: string): string {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = new Date(startOfWeek(end.getTime()));
  start.setDate(start.getDate() - 15 * 7);
  const cells: string[] = [];
  for (let i = 0; i < 16 * 7; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = dayKey(date.getTime());
    const count = counts.get(key) ?? 0;
    const future = date.getTime() > end.getTime() + 86400000;
    cells.push(
      `<button type="button" class="heat-cell lv${heatLevel(count)} ${key === today ? 'today' : ''}" data-day="${key}" aria-label="${esc(formatDayHeading(date.getTime()))} ${count}件" ${future ? 'tabindex="-1"' : ''}></button>`,
    );
  }
  return cells.join('');
}

function monthCells(year: number, month: number, counts: Map<string, number>, today: string): string {
  const first = new Date(year, month, 1);
  const pad = (first.getDay() + 6) % 7;
  const start = addDays(first.getTime(), -pad);
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) {
    const ts = addDays(start, i);
    const date = new Date(ts);
    const key = dayKey(ts);
    const count = counts.get(key) ?? 0;
    const inMonth = date.getMonth() === month;
    cells.push(
      `<button type="button" class="daycell lv${heatLevel(count)} ${inMonth ? '' : 'out'} ${key === today ? 'today' : ''}" data-day="${key}">
        <b>${date.getDate()}</b>
        ${count ? `<small>${count}</small>` : ''}
      </button>`,
    );
  }
  return cells.join('');
}

export function renderDay(root: HTMLElement, iso: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    root.innerHTML = '<p>日付がわからないよ</p>';
    return;
  }
  const entries = sortedEntries(app.categories, app.entries).filter((entry) => {
    const category = app.categories.find((item) => item.id === entry.categoryId);
    return category ? dayKey(occurredAt(entry, category)) === iso : false;
  });
  root.innerHTML = `<div id="day-list"></div>`;
  const list = root.querySelector<HTMLElement>('#day-list');
  if (list) renderEntryList(list, entries, app.categories, 'この日はまだないよ');
}
