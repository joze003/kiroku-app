import { esc } from '../html';
import { navigate } from '../router';
import { app, setShowSecrets } from '../state';
import { versionLabel } from '../version';
import { getSyncView } from '../sync/controller';
import { menuHouseholdStatus } from '../sync/household-label';
import { setTheme, themeChoice, type ThemeChoice } from '../theme';

export const MENU_LINKS: [string, string, string][] = [
  ['/stats', '振', 'ふりかえり'],
  ['/categories', '類', 'カテゴリ編集'],
  ['/sync', '共', 'ふたりで共有'],
  ['/backup', '控', 'バックアップ'],
];

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: 'light', label: '昼' },
  { id: 'dark', label: '夜' },
  { id: 'icons', label: 'アイコン' },
];

export function renderMenu(root: HTMLElement): void {
  const current = themeChoice();
  root.innerHTML = `<div class="theme-row">
      <span>紙の色</span>
      <div class="tog" role="group" aria-label="紙の色">
        ${THEMES.map(
          (theme) =>
            `<button type="button" data-theme-choice="${theme.id}" data-testid="theme-${theme.id}" aria-pressed="${current === theme.id ? 'true' : 'false'}">${theme.label}</button>`,
        ).join('')}
      </div>
    </div>
    <div class="menu">
    ${
      app.secretCategoryCount
        ? `<button type="button" class="menu-item" data-testid="secret-toggle-menu" aria-pressed="${app.showSecrets ? 'true' : 'false'}">
            <span class="mi-icon">${app.showSecrets ? '表' : '伏'}</span>
            <span>表 <small>${app.showSecrets ? 'シークレットを隠す' : 'シークレットを表示'}</small></span>
          </button>`
        : ''
    }
    ${MENU_LINKS.map(([href, icon, label]) => {
      const status = href === '/sync' ? menuHouseholdStatus(getSyncView()) : null;
      const testId = href === '/sync' ? ' data-testid="menu-sync"' : '';
      const text = status ? `${esc(label)}<small class="menu-home" data-testid="menu-household">${esc(status)}</small>` : esc(label);
      return `<button type="button" class="menu-item"${testId} data-href="${esc(href)}"><span class="mi-icon">${icon}</span><span>${text}</span><span class="chev">›</span></button>`;
    }).join('')}
  </div>
  <p class="app-version" data-testid="app-version">${esc(versionLabel())}</p>`;
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/', '/menu'));
  });
  root.querySelector('[data-testid="secret-toggle-menu"]')?.addEventListener('click', () => {
    void setShowSecrets(!app.showSecrets);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.themeChoice;
      if (choice !== 'light' && choice !== 'dark' && choice !== 'icons') return;
      setTheme(choice);
      root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((item) => {
        item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
      });
    });
  });
}
