import { esc } from '../html';
import { computeStats } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app } from '../state';

const RANKS = ['一', '二', '三', '四', '五'];

export function renderStats(root: HTMLElement): void {
  const stats = computeStats(app.categories, app.entries);
  const max = Math.max(1, ...stats.weeks.map((week) => week.count));
  root.innerHTML = `<div class="big">
      <div><b data-testid="stat-week">${stats.weekCount}</b><span>今週</span></div>
      <div><b data-testid="stat-month">${stats.monthCount}</b><span>今月</span></div>
      <div><b>${app.entries.length}</b><span>すべて</span></div>
    </div>
    ${app.secretEntryCount && !app.showSecrets ? '<p class="hint" data-testid="secret-omitted">シークレットはふくめてないよ</p>' : ''}
    <section class="section">
      <h2>週ごと<small>直近8週</small></h2>
      <div class="weeks">${stats.weeks
        .map((week, index) => {
          const height = Math.round((week.count / max) * 100);
          const now = index === stats.weeks.length - 1 ? ' now' : '';
          return `<div class="col${now}"><div class="bar-fill" style="height:${height}%"></div></div>`;
        })
        .join('')}</div>
      <div class="wl">${stats.weeks.map((week) => `<span>${esc(week.label)}</span>`).join('')}</div>
    </section>
    ${
      stats.byCategory.length
        ? `<section class="section"><h2>カテゴリ</h2><div class="list">${stats.byCategory
            .map(
              (row) =>
                `<div class="stat-row"><span><b class="c ${stampTone(row.category)}"${stampStyle(row.category)}>${esc(stampFor(row.category))}</b>${esc(row.category.name)}</span><b>${row.count}<small>${esc(row.extra)}</small></b></div>`,
            )
            .join('')}</div></section>`
        : ''
    }
    ${rankSection(
      'よく飲んだもの',
      stats.topDrinks.map((row) => ({ label: row.label, value: `${row.sum}杯` })),
    )}
    ${rankSection(
      'よく歌った曲',
      stats.topSongs.map((row) => ({ label: row.label, value: `${row.count}回` })),
    )}
    ${
      stats.karaokeId
        ? `<button type="button" class="menu-item" data-want><span>歌いたい ${stats.wantCount}曲</span><span class="chev">›</span></button>`
        : ''
    }`;
  root.querySelector('[data-want]')?.addEventListener('click', () => navigate('/want'));
}

function rankSection(title: string, rows: { label: string; value: string }[]): string {
  if (!rows.length) return '';
  return `<section class="section"><h2>${esc(title)}</h2><ol class="rank">${rows
    .map(
      (row, index) =>
        `<li><span class="r ${index === 0 ? 'one' : ''}">${RANKS[index] ?? ''}</span><span>${esc(row.label)}</span><span class="lead"></span><span class="n">${esc(row.value)}</span></li>`,
    )
    .join('')}</ol></section>`;
}
