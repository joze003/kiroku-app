import { esc } from '../html';
import { computeStats } from '../model';
import { navigate } from '../router';
import { app } from '../state';

export function renderStats(root: HTMLElement): void {
  const stats = computeStats(app.categories, app.entries);
  const max = Math.max(1, ...stats.weeks.map((week) => week.count));
  root.innerHTML = `<div class="stats-hero">
      <div><b data-testid="stat-week">${stats.weekCount}</b><span>今週</span></div>
      <div><b data-testid="stat-month">${stats.monthCount}</b><span>今月</span></div>
    </div>
    ${app.secretEntryCount && !app.showSecrets ? '<p class="hint" data-testid="secret-omitted">シークレットはふくめてないよ</p>' : ''}
    <section class="section">
      <h2>週ごとの件数</h2>
      <div class="bars">${stats.weeks
        .map((week) => {
          const height = Math.round((week.count / max) * 100);
          return `<div class="bar"><div class="bar-fill" style="height:${height}%"></div><span>${esc(week.label)}</span></div>`;
        })
        .join('')}</div>
    </section>
    ${
      stats.byCategory.length
        ? `<section class="section"><h2>カテゴリ</h2><div class="list">${stats.byCategory
            .map(
              (row) => `<div class="stat-row"><span>${esc(row.category.icon)} ${esc(row.category.name)}</span><b>${row.count}<small>${esc(row.extra)}</small></b></div>`,
            )
            .join('')}</div></section>`
        : ''
    }
    ${rankSection('よく飲んだもの', stats.topDrinks.map((row) => `${esc(row.label)} <small>${row.sum}杯 / ${row.count}回</small>`))}
    ${rankSection('よく歌った曲', stats.topSongs.map((row) => `${esc(row.label)} <small>${row.count}回</small>`))}
    ${
      stats.karaokeId
        ? `<button type="button" class="menu-item" data-want><span>歌いたい ${stats.wantCount}曲</span><span class="chev">›</span></button>`
        : ''
    }`;
  root.querySelector('[data-want]')?.addEventListener('click', () => navigate('/want'));
}

function rankSection(title: string, rows: string[]): string {
  if (!rows.length) return '';
  return `<section class="section"><h2>${esc(title)}</h2><ol class="rank">${rows
    .map((row) => `<li>${row}</li>`)
    .join('')}</ol></section>`;
}
