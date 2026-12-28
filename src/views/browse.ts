import { requestAiQa, type AiQaResult } from '../ai';
import { esc } from '../html';
import { entryTitle, formatDayHeading, groupByDay, matchingEntries, occurredAt } from '../model';
import { stampFor, stampStyle, stampTone } from '../present';
import { navigate } from '../router';
import { app } from '../state';
import { renderDayGroups } from '../ui';
import { renderBoard } from './board';

const QA_EXAMPLES = ['今月中に使うクーポンある？', '期限が近いものは？'];

export function renderBrowse(root: HTMLElement): void {
  const hidden = app.secretEntryCount && !app.showSecrets ? '<p class="hint">シークレットはふくめてないよ</p>' : '';
  root.innerHTML = `<div class="view-find">
      <div class="chips ai-mode-tabs" role="tablist" aria-label="検索モード">
        <button type="button" class="chip" role="tab" data-browse-mode="search" aria-pressed="true">さがす</button>
        <button type="button" class="chip" role="tab" data-browse-mode="ai" aria-pressed="false">AIに聞く</button>
      </div>
      <div data-mode-search>
        <input data-testid="global-search" type="search" enterkeyhint="search" placeholder="記録をさがす" autocomplete="off" aria-label="記録をさがす" />
        <p class="search-count" data-testid="global-search-count" aria-live="polite"></p>
        <div class="chips">
          <button type="button" class="chip" data-testid="all-records">すべての記録</button>
          <button type="button" class="chip" data-testid="open-calendar">暦</button>
          <button type="button" class="chip" data-testid="open-recap">ふりかえり</button>
        </div>
      </div>
      <div data-mode-ai hidden>
        <input data-testid="ai-qa-input" type="search" enterkeyhint="search" placeholder="例：今月中に使うクーポンある？" autocomplete="off" aria-label="AIに質問する" />
        <button type="button" class="btn block ai-qa-submit" data-testid="ai-qa-btn">AIに聞く</button>
        <div class="chips ai-qa-examples">
          ${QA_EXAMPLES.map((q) => `<button type="button" class="chip" data-qa-example="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
      </div>
    </div>
    ${hidden}
    <div id="board"></div>
    <div id="hits" hidden></div>
    <div id="ai-qa-panel" class="ai-qa-panel" hidden></div>`;

  const board = root.querySelector<HTMLElement>('#board');
  const hits = root.querySelector<HTMLElement>('#hits');
  const qaPanel = root.querySelector<HTMLElement>('#ai-qa-panel');
  const searchWrap = root.querySelector<HTMLElement>('[data-mode-search]');
  const aiWrap = root.querySelector<HTMLElement>('[data-mode-ai]');
  const modeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-browse-mode]')];
  const input = root.querySelector<HTMLInputElement>('[data-testid="global-search"]');
  const count = root.querySelector<HTMLElement>('[data-testid="global-search-count"]');
  const qaInput = root.querySelector<HTMLInputElement>('[data-testid="ai-qa-input"]');
  const qaBtn = root.querySelector<HTMLButtonElement>('[data-testid="ai-qa-btn"]');
  if (!board || !hits || !qaPanel || !searchWrap || !aiWrap || !input || !qaInput || !qaBtn) return;

  let mode: 'search' | 'ai' = 'search';
  let qaLoading = false;
  let qaError = '';
  let qaResult: AiQaResult | null = null;

  const drawQaPanel = () => {
    const note = '<p class="hint ai-secret-note">※シークレットの記録は検索対象外</p>';
    if (qaLoading) {
      qaPanel.innerHTML = `${note}<div class="ai-answer-card"><p>記録をさがしているよ…</p></div>`;
      return;
    }
    if (qaError) {
      qaPanel.innerHTML = `${note}<p class="err" role="alert">${esc(qaError)}</p>`;
      return;
    }
    if (!qaResult) {
      qaPanel.innerHTML = `${note}<div class="empty"><p>うろ覚えの言葉でそのまま聞いてみてね。</p></div>`;
      return;
    }
    const catById = new Map(app.categories.filter((c) => !c.secret).map((c) => [c.id, c]));
    const entryById = new Map(app.entries.map((e) => [e.id, e]));
    const matchCards = qaResult.matches
      .map((match) => {
        const entry = entryById.get(match.entryId);
        const category = entry ? catById.get(entry.categoryId) : undefined;
        if (!entry || !category) return '';
        const dateStr = formatDayHeading(occurredAt(entry, category));
        return `<button type="button" class="ai-match-card" data-qa-entry="${esc(entry.id)}">
          <span class="c ${stampTone(category)}"${stampStyle(category)}>${esc(stampFor(category))}</span>
          <span class="ai-match-body">
            <strong>${esc(entryTitle(entry, category))}</strong>
            <small>${esc(category.name)} ・ ${esc(dateStr)}</small>
            ${match.reason ? `<span class="ai-match-reason">${esc(match.reason)}</span>` : ''}
          </span>
        </button>`;
      })
      .filter(Boolean)
      .join('');

    qaPanel.innerHTML = `${note}
      <div class="ai-answer-card" data-testid="ai-qa-answer">
        <div class="ai-answer-kicker">AIの回答</div>
        <p>${esc(qaResult.answer)}</p>
      </div>
      ${matchCards ? `<div class="ai-match-list">${matchCards}</div>` : ''}`;

    qaPanel.querySelectorAll<HTMLButtonElement>('[data-qa-entry]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(`/e/${btn.dataset.qaEntry || ''}`));
    });
  };

  const drawSearch = () => {
    const query = input.value;
    if (query.trim()) {
      const matched = matchingEntries(app.categories, app.entries, query);
      if (count) count.textContent = `検索結果 ${matched.length}件`;
      board.hidden = true;
      hits.hidden = false;
      renderDayGroups(hits, groupByDay(app.categories, matched), app.categories, '該当する記録はないよ', false, true);
      return;
    }
    if (count) count.textContent = '';
    hits.hidden = true;
    hits.replaceChildren();
    board.hidden = false;
    renderBoard(board, 'view');
  };

  const applyMode = (next: 'search' | 'ai') => {
    mode = next;
    modeButtons.forEach((btn) => btn.setAttribute('aria-pressed', btn.dataset.browseMode === mode ? 'true' : 'false'));
    searchWrap.hidden = mode !== 'search';
    aiWrap.hidden = mode !== 'ai';
    if (mode === 'ai') {
      board.hidden = true;
      hits.hidden = true;
      qaPanel.hidden = false;
      drawQaPanel();
    } else {
      qaPanel.hidden = true;
      drawSearch();
    }
  };

  const runQa = async () => {
    const question = qaInput.value.trim();
    if (!question || qaLoading) return;
    qaLoading = true;
    qaError = '';
    qaBtn.disabled = true;
    qaBtn.textContent = 'AIが検索中…';
    drawQaPanel();
    try {
      qaResult = await requestAiQa({
        question,
        categories: app.categories,
        entries: app.entries,
      });
    } catch (error) {
      qaError = error instanceof Error ? error.message : 'AI検索に失敗したよ';
    } finally {
      qaLoading = false;
      qaBtn.disabled = false;
      qaBtn.textContent = 'AIに聞く';
      drawQaPanel();
    }
  };

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetMode = btn.dataset.browseMode === 'ai' ? 'ai' : 'search';
      applyMode(targetMode);
    });
  });

  input.addEventListener('input', drawSearch);
  qaBtn.addEventListener('click', () => void runQa());
  qaInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void runQa();
    }
  });
  root.querySelectorAll<HTMLButtonElement>('[data-qa-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      qaInput.value = btn.dataset.qaExample || '';
      void runQa();
    });
  });

  root.querySelector('[data-testid="open-recap"]')?.addEventListener('click', () => navigate('/stats', '/view'));
  root.querySelector('[data-testid="all-records"]')?.addEventListener('click', () => navigate('/timeline', '/view'));
  root.querySelector('[data-testid="open-calendar"]')?.addEventListener('click', () => navigate('/calendar', '/view'));
  applyMode('search');
}
