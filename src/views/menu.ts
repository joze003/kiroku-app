import { esc } from '../html';
import { navigate } from '../router';
import { app, setShowSecrets } from '../state';
import { getSyncView } from '../sync/controller';
import { menuHouseholdStatus } from '../sync/household-label';
import { setTheme, themeChoice, type ThemeChoice } from '../theme';

const LINKS: [string, string, string][] = [
  ['/accounts', '鍵', 'アカウント帳'],
  ['/categories', '類', 'カテゴリ'],
  ['/sync', '共', 'ふたりで共有'],
  ['/want', '歌', '歌いたいリスト'],
  ['/backup', '控', 'バックアップ'],
  ['/install', '置', 'ホーム画面に追加'],
  ['/security', '守', 'この端末'],
];

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: '端末' },
  { id: 'light', label: '昼' },
  { id: 'dark', label: '夜' },
];

export function renderMenu(root: HTMLElement): void {
  const current = themeChoice();
  root.innerHTML = `<div class="theme-row">
      <span>紙の色</span>
      <div class="tog" role="group" aria-label="紙の色">
        ${THEMES.map(
          (theme) =>
            `<button type="button" data-theme-choice="${theme.id}" aria-pressed="${current === theme.id ? 'true' : 'false'}">${theme.label}</button>`,
        ).join('')}
      </div>
    </div>
    <div class="menu">
    ${
      app.secretCategoryCount
        ? `<button type="button" class="menu-item" data-testid="secret-toggle-menu" aria-pressed="${app.showSecrets ? 'true' : 'false'}">
            <span class="mi-icon">${app.showSecrets ? '表' : '伏'}</span>
            <span>${app.showSecrets ? 'シークレットを隠す' : 'シークレットを表示'}</span>
          </button>`
        : ''
    }
    ${LINKS.map(([href, icon, label]) => {
      const status = href === '/sync' ? menuHouseholdStatus(getSyncView()) : null;
      const testId = href === '/sync' ? ' data-testid="menu-sync"' : '';
      const text = status ? `${esc(label)}<small class="menu-home" data-testid="menu-household">${esc(status)}</small>` : esc(label);
      return `<button type="button" class="menu-item"${testId} data-href="${esc(href)}"><span class="mi-icon">${icon}</span><span>${text}</span><span class="chev">›</span></button>`;
    }).join('')}
  </div>
  <div class="callout">
    <p>記録は、まずこの端末に残る。ふたりで共有をオンにすると、カテゴリは最初から暗号化されて相手に届くよ。外したいときは、編集で「自分だけにする」にチェックを入れてね。</p>
    <p>シークレットのカテゴリは、表示するまで一覧や集計には出さない。スマホのロックで、この端末を守ってね。</p>
    <p>アカウント帳のログインも、最初から共有。「自分だけにする」にチェックすると、この端末だけ。</p>
    <p data-persist>${app.persisted ? 'この端末に残す許可があるよ' : 'ホーム画面に追加すると消えにくいよ'}</p>
  </div>`;
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/', '/menu'));
  });
  root.querySelector('[data-testid="secret-toggle-menu"]')?.addEventListener('click', () => {
    void setShowSecrets(!app.showSecrets);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.themeChoice;
      if (choice !== 'system' && choice !== 'light' && choice !== 'dark') return;
      setTheme(choice);
      root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((item) => {
        item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
      });
    });
  });
}
