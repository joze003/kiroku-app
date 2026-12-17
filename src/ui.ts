import { dayOneBadgeHtml, isDayOneCategory } from './dayone';
import { esc, linkify } from './html';
import { entrySubtitle, entryTitle, formatTime, isPasswordField, occurredAt, relativeDayHeading, type DayGroup } from './model';
import { stampFor, stampStyle, stampTone } from './present';
import { navigate } from './router';
import { confirmDeleteEntry } from './delete-entry';
import { app, saveEntry } from './state';
import { toast } from './toast';
import type { Category, Entry } from './types';

export function pinPadHtml(okButton: string): string {
  const key = (digit: number) =>
    `<button type="button" class="key" data-testid="pin-${digit}" data-digit="${digit}">${digit}</button>`;
  return `<div class="genko">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}
    <button type="button" class="key key-muted" data-testid="pin-del" aria-label="一文字けす">消す</button>
    ${key(0)}
    ${okButton}
  </div>`;
}

export function bindPinPad(root: ParentNode, handlers: { digit: (digit: string) => void; del: () => void }): void {
  root.querySelectorAll<HTMLButtonElement>('[data-digit]').forEach((button) => {
    button.addEventListener('click', () => handlers.digit(button.dataset.digit || ''));
  });
  root.querySelector('[data-testid="pin-del"]')?.addEventListener('click', () => handlers.del());
}

function figureOf(entry: Entry, category: Category): { num: string; unit: string } | null {
  for (const field of category.fields) {
    if (field.type !== 'number') continue;
    const value = entry.values[field.id];
    if (typeof value !== 'number' || value === 0) continue;
    return { num: String(value), unit: field.unit ?? '' };
  }
  return null;
}

function ratingOf(entry: Entry, category: Category): number {
  for (const field of category.fields) {
    if (field.type !== 'rating') continue;
    const value = entry.values[field.id];
    if (typeof value === 'number' && value > 0) return Math.max(0, Math.min(5, Math.round(value)));
  }
  return 0;
}

function metaLine(entry: Entry, category: Category, figure: { num: string; unit: string } | null): string {
  const token = figure ? `${figure.num}${figure.unit}` : '';
  return entrySubtitle(entry, category)
    .split(' · ')
    .filter((part) => part && part !== token && !/^★+$/.test(part))
    .join(' ・ ');
}

function diamonds(count: number): string {
  if (!count) return '';
  return `<span class="diamonds" aria-label="星${count}">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= count ? 'on' : ''}"></i>`).join('')}</span>`;
}

function copyIcon(): string {
  return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 3h10a2 2 0 0 1 2 2v13h-2V5H8V3Zm-3 4h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h9V9H5Z"/></svg>';
}

function passwordButtons(entry: Entry, category: Category): string {
  return category.fields
    .filter((field) => isPasswordField(field) && typeof entry.values[field.id] === 'string' && entry.values[field.id] !== '')
    .map(
      (field) =>
        `<button type="button" class="pass-reveal" data-reveal-entry="${esc(entry.id)}" data-reveal-field="${esc(field.id)}" aria-pressed="false" aria-label="${esc(field.label)}を表示">●●●●</button>`,
    )
    .join('');
}

function textCopyButtons(entry: Entry, category: Category): string {
  return category.fields
    .filter((field) => field.type === 'text' && !isPasswordField(field) && typeof entry.values[field.id] === 'string' && entry.values[field.id] !== '')
    .map((field) =>
      `<button type="button" class="text-copy" data-copy-entry="${esc(entry.id)}" data-copy-field="${esc(field.id)}" aria-label="${esc(field.label)}をコピー" title="${esc(field.label)}をコピー">${copyIcon()}</button>`,
    )
    .join('');
}

function rowHtml(entry: Entry, category: Category, showDayOne: boolean): string {
  const when = occurredAt(entry, category);
  const figure = figureOf(entry, category);
  const meta = metaLine(entry, category, figure);
  const rating = ratingOf(entry, category);
  const authorName = entry.authorName?.trim();
  const who = authorName && authorName !== 'なまえ' ? `<span class="card-who">${esc(authorName)}</span>` : '';
  const value = figure ? `${esc(figure.num)}${figure.unit ? `<small>${esc(figure.unit)}</small>` : ''}` : '';
  const copyButtons = textCopyButtons(entry, category);
  const dayOne = showDayOne && isDayOneCategory(category);
  const copies = copyButtons ? `<span class="text-copy-list">${copyButtons}</span>` : '';
  const side = dayOne ? `<span class="entry-side">${dayOneBadgeHtml(entry.dayOneLinked === true)}${copies}</span>` : copies;
  return `<li class="ruled-row swipe-row ${category.secret ? 'is-secret' : ''} ${category.history ? 'has-history' : ''} ${dayOne ? 'has-dayone' : ''}">
    <div class="entry-front">
      <div class="ruled-main" role="button" tabindex="0" data-entry="${esc(entry.id)}" aria-label="${esc(entryTitle(entry, category))}">
        <span class="t">${esc(formatTime(when))}</span>
        <span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>
        <span class="ti">${linkify(entryTitle(entry, category))}<span class="me">${linkify(meta)}${diamonds(rating)}${who}</span></span>
        <span class="v">${value}</span>
      </div>
      ${passwordButtons(entry, category)}
      ${side}
      ${category.history ? `<button type="button" class="history-btn" data-complete="${esc(entry.id)}" aria-pressed="${entry.completed ? 'true' : 'false'}" aria-label="${entry.completed ? '未完了にする' : '完了にする'}">${entry.completed ? '完了' : '未完'}</button>` : ''}
    </div>
  </li>`;
}

export function renderEntryList(container: HTMLElement, entries: Entry[], categories: Category[], empty: string, showDayOne = false): void {
  if (!entries.length) {
    container.innerHTML = `<div class="empty"><p>${esc(empty)}</p></div>`;
    return;
  }
  const byId = new Map(categories.map((category) => [category.id, category]));
  container.innerHTML = `<ul class="ruled">${entries
    .map((entry) => {
      const category = byId.get(entry.categoryId);
      return category ? rowHtml(entry, category, showDayOne) : '';
    })
    .join('')}</ul>`;
  container.querySelectorAll<HTMLElement>('[data-entry]').forEach((button) => {
    const row = button.closest<HTMLElement>('.swipe-row');
    const front = row?.querySelector<HTMLElement>('.entry-front');
    let start: { x: number; y: number } | null = null;
    let moved = false;
    let ignoreClickUntil = 0;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest('a, button'))) return;
      start = { x: event.clientX, y: event.clientY };
      moved = false;
      ignoreClickUntil = 0;
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointermove', (event) => {
      if (!start || !front || !row) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.abs(dx) <= Math.abs(dy) || dx >= 0) return;
      moved = true;
      row.classList.add('is-swiping');
      front.style.transform = `translateX(${Math.max(-84, dx)}px)`;
      if (event.cancelable) event.preventDefault();
    });
    button.addEventListener('pointerup', (event) => {
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      start = null;
      row?.classList.remove('is-swiping');
      if (dx <= -48 && Math.abs(dx) > Math.abs(dy)) {
        moved = true;
        ignoreClickUntil = Date.now() + 700;
        if (front) front.style.transform = 'translateX(-48px)';
        const entry = app.entries.find((item) => item.id === button.dataset.entry);
        if (entry) {
          void confirmDeleteEntry(entry).then((deleted) => {
            if (!deleted && front) front.style.transform = '';
          });
        } else if (front) front.style.transform = '';
      } else if (moved) {
        if (front) front.style.transform = '';
      }
    });
    button.addEventListener('pointercancel', () => {
      start = null;
      moved = false;
      if (front) front.style.transform = '';
    });
    button.addEventListener('click', (event) => {
      if (Date.now() < ignoreClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        moved = false;
        return;
      }
      if (moved) {
        event.preventDefault();
        event.stopPropagation();
        moved = false;
        return;
      }
      if (event.target instanceof Element && event.target.closest('a')) return;
      navigate(`/e/${button.dataset.entry || ''}`);
    });
    button.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target === button) {
        event.preventDefault();
        navigate(`/e/${button.dataset.entry || ''}`);
      }
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-complete]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const entry = app.entries.find((item) => item.id === button.dataset.complete);
      if (entry) void saveEntry({ ...entry, completed: !entry.completed, updatedAt: Date.now(), values: { ...entry.values } });
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-reveal-entry]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const entry = app.entries.find((item) => item.id === button.dataset.revealEntry);
      const value = entry?.values[button.dataset.revealField || ''];
      const shown = button.getAttribute('aria-pressed') === 'true';
      if (shown || typeof value !== 'string') {
        button.textContent = '●●●●';
        button.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-label', 'パスワードを表示');
        return;
      }
      button.textContent = value;
      button.setAttribute('aria-pressed', 'true');
      button.setAttribute('aria-label', 'パスワードを隠す');
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-copy-entry]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const entry = app.entries.find((item) => item.id === button.dataset.copyEntry);
      const category = entry && app.categories.find((item) => item.id === entry.categoryId);
      const field = category?.fields.find((item) => item.id === button.dataset.copyField);
      const value = field && entry?.values[field.id];
      if (typeof value !== 'string' || !navigator.clipboard?.writeText) {
        toast('コピーできなかった');
        return;
      }
      void navigator.clipboard.writeText(value).then(
        () => toast('テキストをコピーしたよ'),
        (error: unknown) => {
          console.error(error);
          toast('コピーできなかった');
        },
      );
    });
  });
}

/** Year and month folds. The newest year and its newest month start open, unless every fold should stay open. */
export function dayGroupsMarkup(groups: DayGroup[], empty: string, now = Date.now(), openAll = false): string {
  if (!groups.length) return `<div class="empty"><p>${esc(empty)}</p></div>`;
  type MonthFold = { key: string; label: string; days: string };
  type YearFold = { year: number; months: MonthFold[] };
  const years: YearFold[] = [];
  for (const group of groups) {
    const date = new Date(group.ts);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    let yearFold = years.find((item) => item.year === year);
    if (!yearFold) {
      yearFold = { year, months: [] };
      years.push(yearFold);
    }
    const key = `${year}-${month}`;
    let monthFold = yearFold.months.find((item) => item.key === key);
    if (!monthFold) {
      monthFold = { key, label: `${month}月`, days: '' };
      yearFold.months.push(monthFold);
    }
    monthFold.days += `<section class="section"><h2>${esc(relativeDayHeading(group.ts, now))}</h2><div data-day="${esc(group.key)}"></div></section>`;
  }
  const openYear = years[0]?.year;
  const openMonth = years[0]?.months[0]?.key;
  return years
    .map((year) => {
      const months = year.months
        .map((month) => {
          const open = openAll || month.key === openMonth;
          return `<details class="fold-month"${open ? ' open' : ''}><summary>${esc(month.label)}</summary>${month.days}</details>`;
        })
        .join('');
      const open = openAll || year.year === openYear;
      return `<details class="fold-year"${open ? ' open' : ''}><summary>${year.year}年</summary>${months}</details>`;
    })
    .join('');
}

export function renderDayGroups(container: HTMLElement, groups: DayGroup[], categories: Category[], empty: string, now = Date.now(), showDayOne = false, openAll = false): void {
  container.innerHTML = dayGroupsMarkup(groups, empty, now, openAll);
  if (!groups.length) return;
  for (const group of groups) {
    const host = container.querySelector<HTMLElement>(`[data-day="${CSS.escape(group.key)}"]`);
    if (!host) continue;
    renderEntryList(host, group.entries, categories, '', showDayOne);
  }
}
