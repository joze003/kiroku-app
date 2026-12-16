import { esc } from '../html';
import { stampStyle, stampTone } from '../present';
import { shareRecapImage } from '../recap-card';
import {
  buildRecap,
  currentSpan,
  isCurrentSpan,
  shiftSpan,
  spanLabel,
  type Recap,
  type RecapSpan,
} from '../recap';
import { app } from '../state';
import { toast } from '../toast';

let span: RecapSpan = currentSpan();

export function renderRecap(root: HTMLElement): void {
  const screenRecap = buildRecap(app.categories, app.entries, span);
  const atEnd = isCurrentSpan(span);
  root.innerHTML = `<div class="recap-kind tog" role="group" aria-label="ふりかえりの期間">
      <button type="button" data-recap-kind="month" aria-pressed="${span.kind === 'month' ? 'true' : 'false'}">月</button>
      <button type="button" data-recap-kind="year" aria-pressed="${span.kind === 'year' ? 'true' : 'false'}">年</button>
    </div>
    <div class="recap-nav">
      <button type="button" class="icon-btn" data-recap-prev aria-label="前の期間">‹</button>
      <strong data-testid="recap-title">${esc(spanLabel(span))}</strong>
      <button type="button" class="icon-btn" data-recap-next aria-label="次の期間" ${atEnd ? 'disabled' : ''}>›</button>
    </div>
    ${secretHint(screenRecap)}
    <div class="big">
      <div><b data-testid="recap-total">${screenRecap.total}</b><span>件</span></div>
      <div><b data-testid="recap-days">${screenRecap.activeDays}</b><span>書いた日</span></div>
      <div><b data-testid="recap-streak">${screenRecap.longestStreak}</b><span>連続</span></div>
    </div>
    <p class="hint" data-testid="recap-compare">${esc(screenRecap.compareText)}</p>
    ${screenRecap.total ? bodyHtml(screenRecap) : '<div class="empty"><p>この期間の記録はまだないよ</p></div>'}
    <div class="recap-actions">
      <button type="button" class="btn" data-testid="recap-share">画像で保存</button>
    </div>`;
  root.querySelectorAll<HTMLButtonElement>('[data-recap-kind]').forEach((button) => {
    button.addEventListener('click', () => {
      const kind: RecapSpan['kind'] = button.dataset.recapKind === 'year' ? 'year' : 'month';
      const next: RecapSpan = { ...span, kind };
      span = kind === 'year' ? { ...next, year: Math.min(next.year, new Date().getFullYear()) } : shiftSpan(next, 0);
      renderRecap(root);
    });
  });
  root.querySelector('[data-recap-prev]')?.addEventListener('click', () => {
    span = shiftSpan(span, -1);
    renderRecap(root);
  });
  root.querySelector('[data-recap-next]')?.addEventListener('click', () => {
    span = shiftSpan(span, 1);
    renderRecap(root);
  });
  root.querySelector('[data-testid="recap-share"]')?.addEventListener('click', () => {
    const button = root.querySelector<HTMLButtonElement>('[data-testid="recap-share"]');
    if (button) button.disabled = true;
    const image = imageRecap();
    void shareRecapImage(image, span).then(
      (result) => {
        if (button) button.disabled = false;
        if (result === 'saved') toast('画像を保存したよ');
        if (result === 'failed') toast('画像にできなかった');
      },
      () => {
        if (button) button.disabled = false;
        toast('画像にできなかった');
      },
    );
  });
}

function secretHint(recap: Recap): string {
  const hidden = (!app.showSecrets && app.secretEntryCount > 0) || recap.secretsOmitted;
  return hidden ? '<p class="hint" data-testid="secret-omitted">シークレットはふくめてないよ</p>' : '';
}

function imageRecap(): Recap {
  const recap = buildRecap(app.categories, app.entries, span, { hideSecrets: true });
  if ((!app.showSecrets && app.secretEntryCount > 0) || recap.secretsOmitted) recap.secretsOmitted = true;
  return recap;
}

function bodyHtml(recap: Recap): string {
  const categories = recap.categories.length
    ? `<section class="section"><h2>カテゴリ</h2><div class="list">${recap.categories
        .map(
          (row) =>
            `<div class="stat-row"><span><b class="c ${stampTone({ icon: '', name: row.name, color: row.color })}"${stampStyle({ icon: '', name: row.name, color: row.color })}>${esc(row.stamp)}</b>${esc(row.name)}</span><b>${row.count}</b></div>`,
        )
        .join('')}</div></section>`
    : '';
  const facts: string[] = [];
  if (recap.topCategory) facts.push(`いちばん多いのは${recap.topCategory.name}（${recap.topCategory.count}件）`);
  if (recap.busiestDay) facts.push(`いちばん多い日は${recap.busiestDay.label}（${recap.busiestDay.count}件）`);
  if (recap.rating) facts.push(`評価の平均は ${formatAverage(recap.rating.average)}（${recap.rating.count}件）`);
  const factBlock = facts.length ? `<section class="section"><h2>めだったこと</h2><ul class="recap-facts">${facts.map((fact) => `<li>${esc(fact)}</li>`).join('')}</ul></section>` : '';
  const highlightBlock = recap.highlights.length
    ? `<section class="section"><h2>よく出てきたもの</h2><div class="list">${recap.highlights
        .map((row) => `<div class="stat-row"><span>${esc(row.label)}</span><b>${esc(row.value)}</b></div>`)
        .join('')}</div></section>`
    : '';
  return `${categories}${factBlock}${highlightBlock}`;
}

function formatAverage(average: number): string {
  return Number.isInteger(average) ? String(average) : average.toFixed(1);
}
